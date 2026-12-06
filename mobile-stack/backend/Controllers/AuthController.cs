using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;
using MizanHealth.Api.Data;
using MizanHealth.Api.Models;

namespace MizanHealth.Api.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly IConfiguration _config;
    private readonly IConfigurationManager<OpenIdConnectConfiguration> _googleOidcConfig;
    private readonly ILogger<AuthController> _logger;

    public AuthController(
        AppDbContext db,
        IConfiguration config,
        IConfigurationManager<OpenIdConnectConfiguration> googleOidcConfig,
        ILogger<AuthController> logger)
    {
        _db = db;
        _config = config;
        _googleOidcConfig = googleOidcConfig;
        _logger = logger;
    }

    public record GoogleLoginRequest(string IdToken);
    public record EmailLoginRequest(string Email, string Password);
    public record RegisterRequest(string Email, string Password, string Name);

    [HttpPost("register")]
    public async Task<IActionResult> Register([FromBody] RegisterRequest request)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(request.Password) || request.Password.Length < 6)
        {
            return BadRequest(new { error = "Valid email and password (min 6 characters) are required." });
        }

        if (await _db.Users.AnyAsync(u => u.Email == email))
        {
            return Conflict(new { error = "An account with this email already exists." });
        }

        var user = new AppUser
        {
            Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(request.Password),
            Name = string.IsNullOrWhiteSpace(request.Name) ? email.Split('@')[0] : request.Name.Trim()
        };

        _db.Users.Add(user);
        await _db.SaveChangesAsync();

        var token = GenerateJwtToken(user);
        return Created("", new { token, user = ToUserDto(user) });
    }

    [HttpPost("login")]
    public async Task<IActionResult> Login([FromBody] EmailLoginRequest request)
    {
        var email = request.Email.Trim().ToLowerInvariant();
        var user = await _db.Users.FirstOrDefaultAsync(u => u.Email == email);
        if (user == null || string.IsNullOrEmpty(user.PasswordHash) || !BCrypt.Net.BCrypt.Verify(request.Password, user.PasswordHash))
        {
            return Unauthorized(new { error = "Invalid email or password." });
        }

        var token = GenerateJwtToken(user);
        return Ok(new { token, user = ToUserDto(user) });
    }

    [HttpPost("google-login")]
    [EnableRateLimiting("google-login")]
    public async Task<IActionResult> GoogleLogin([FromBody] GoogleLoginRequest request, CancellationToken ct)
    {
        var idToken = request.IdToken?.Trim();
        if (string.IsNullOrWhiteSpace(idToken))
        {
            return BadRequest(new { error = "idToken is required." });
        }

        // Reject OAuth access tokens (ya29...) — only JWT ID tokens (ey...) are valid
        if (!idToken.StartsWith("ey", StringComparison.Ordinal) || idToken.Count(c => c == '.') != 2)
        {
            return Unauthorized(new { error = "Expected a Google JWT ID token, not an access token." });
        }

        var googleClientId = _config["Google:WebClientId"];
        if (string.IsNullOrWhiteSpace(googleClientId))
        {
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new { error = "Google Sign-In is not configured." });
        }

        try
        {
            var oidcConfig = await _googleOidcConfig.GetConfigurationAsync(ct);

            var validationParameters = new TokenValidationParameters
            {
                ValidateIssuer = true,
                ValidIssuers = new[] { "https://accounts.google.com", "accounts.google.com" },
                ValidateAudience = true,
                ValidAudience = googleClientId,
                ValidateLifetime = true,
                ValidateIssuerSigningKey = true,
                IssuerSigningKeys = oidcConfig.SigningKeys,
                ClockSkew = TimeSpan.FromMinutes(2)
            };

            var handler = new JwtSecurityTokenHandler();
            var principal = handler.ValidateToken(idToken, validationParameters, out var validatedToken);

            if (validatedToken is not JwtSecurityToken jwtToken ||
                !string.Equals(jwtToken.Header.Alg, SecurityAlgorithms.RsaSha256, StringComparison.OrdinalIgnoreCase))
            {
                return Unauthorized(new { error = "Invalid ID token signing algorithm." });
            }

            // Enforce strict maximum token age of 1 hour based on issued-at (iat)
            var iatClaim = jwtToken.Claims.FirstOrDefault(c => c.Type == JwtRegisteredClaimNames.Iat)?.Value;
            if (!long.TryParse(iatClaim, out var iatEpoch))
            {
                return Unauthorized(new { error = "Missing iat claim on Google ID token." });
            }
            var tokenAge = DateTimeOffset.UtcNow - DateTimeOffset.FromUnixTimeSeconds(iatEpoch);
            if (tokenAge > TimeSpan.FromHours(1) || tokenAge < TimeSpan.FromMinutes(-5))
            {
                return Unauthorized(new { error = "Google ID token is older than 1 hour." });
            }

            var emailVerified = principal.FindFirst("email_verified")?.Value;
            if (!string.Equals(emailVerified, "true", StringComparison.OrdinalIgnoreCase))
            {
                return Unauthorized(new { error = "Google account email is not verified." });
            }

            // Always extract email and googleId from verified claims (never trust client-submitted email)
            var googleId = principal.FindFirstValue(ClaimTypes.NameIdentifier)
                ?? jwtToken.Claims.FirstOrDefault(c => c.Type == JwtRegisteredClaimNames.Sub)?.Value;
            var email = (principal.FindFirstValue(ClaimTypes.Email)
                ?? jwtToken.Claims.FirstOrDefault(c => c.Type == JwtRegisteredClaimNames.Email)?.Value)
                ?.Trim()
                .ToLowerInvariant();

            if (string.IsNullOrWhiteSpace(googleId) || string.IsNullOrWhiteSpace(email))
            {
                return Unauthorized(new { error = "Required identity claims missing in Google ID token." });
            }

            var user = await _db.Users.FirstOrDefaultAsync(
                u => u.GoogleId == googleId || u.Email == email,
                ct);

            if (user == null)
            {
                var name = principal.FindFirstValue(ClaimTypes.Name)
                    ?? jwtToken.Claims.FirstOrDefault(c => c.Type == "name")?.Value
                    ?? email.Split('@')[0];

                user = new AppUser
                {
                    Email = email,
                    GoogleId = googleId,
                    PasswordHash = string.Empty,
                    Name = name
                };
                _db.Users.Add(user);
                await _db.SaveChangesAsync(ct);
            }
            else if (string.IsNullOrEmpty(user.GoogleId))
            {
                user.GoogleId = googleId;
                await _db.SaveChangesAsync(ct);
            }

            var appJwt = GenerateJwtToken(user);
            return Ok(new { token = appJwt, user = ToUserDto(user) });
        }
        catch (SecurityTokenException)
        {
            // Never log raw tokens
            _logger.LogWarning("Rejected invalid Google ID token attempt from {RemoteIp}", HttpContext.Connection.RemoteIpAddress);
            return Unauthorized(new { error = "Invalid or expired Google ID token." });
        }
    }

    private string GenerateJwtToken(AppUser user)
    {
        var jwtKey = _config["Jwt:Key"]
            ?? throw new InvalidOperationException("Jwt:Key is not configured.");
        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);

        var claims = new[]
        {
            new Claim(JwtRegisteredClaimNames.Sub, user.Id.ToString()),
            new Claim(ClaimTypes.NameIdentifier, user.Id.ToString()),
            new Claim(JwtRegisteredClaimNames.Email, user.Email),
            new Claim(JwtRegisteredClaimNames.Jti, Guid.NewGuid().ToString())
        };

        var token = new JwtSecurityToken(
            issuer: _config["Jwt:Issuer"] ?? "MizanHealth",
            audience: _config["Jwt:Audience"] ?? "MizanMobile",
            claims: claims,
            expires: DateTime.UtcNow.AddDays(7),
            signingCredentials: creds);

        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    private static object ToUserDto(AppUser u) => new
    {
        u.Id,
        u.Email,
        u.Name,
        u.GoogleId,
        u.DailyCaloriesTarget,
        u.DailyProteinTargetG,
        u.DailyCarbsTargetG,
        u.DailyFatTargetG
    };
}
