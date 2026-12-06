using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace MizanHealth.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/build")]
public class BuildController : ControllerBase
{
    // Single-flight lock ensures only one Gradle build runs at a time to prevent CPU/RAM exhaustion
    private static readonly SemaphoreSlim BuildLock = new(1, 1);

    private readonly IConfiguration _config;
    private readonly ILogger<BuildController> _logger;

    public BuildController(IConfiguration config, ILogger<BuildController> logger)
    {
        _config = config;
        _logger = logger;
    }

    [HttpPost("generate-apk")]
    [EnableRateLimiting("build-apk")]
    public async Task<IActionResult> GenerateApk(CancellationToken ct)
    {
        // Optional secondary protection: restrict builds to configured builder emails or server API key
        var configuredApiKey = _config["Build:ApiKey"];
        if (!string.IsNullOrWhiteSpace(configuredApiKey))
        {
            var headerKey = Request.Headers["X-Build-Api-Key"].FirstOrDefault() ?? string.Empty;
            var expectedBytes = Encoding.UTF8.GetBytes(configuredApiKey);
            var providedBytes = Encoding.UTF8.GetBytes(headerKey);
            if (expectedBytes.Length != providedBytes.Length ||
                !CryptographicOperations.FixedTimeEquals(expectedBytes, providedBytes))
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { error = "Invalid build authorization key." });
            }
        }

        var allowedEmails = _config.GetSection("Build:AllowedBuilderEmails").Get<string[]>();
        if (allowedEmails is { Length: > 0 })
        {
            var callerEmail = User.FindFirstValue(ClaimTypes.Email) ?? User.FindFirstValue("email");
            if (string.IsNullOrWhiteSpace(callerEmail) ||
                !allowedEmails.Any(e => string.Equals(e.Trim(), callerEmail.Trim(), StringComparison.OrdinalIgnoreCase)))
            {
                return StatusCode(StatusCodes.Status403Forbidden, new { error = "Account is not authorized to trigger server builds." });
            }
        }

        var androidRootRaw = _config["Build:AndroidProjectPath"];
        if (string.IsNullOrWhiteSpace(androidRootRaw))
        {
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new { error = "Build:AndroidProjectPath is not configured on the server." });
        }

        var androidRoot = Path.GetFullPath(androidRootRaw);
        if (!Directory.Exists(androidRoot))
        {
            return StatusCode(StatusCodes.Status503ServiceUnavailable, new { error = "Configured Android project directory does not exist." });
        }

        if (!await BuildLock.WaitAsync(0, ct))
        {
            return Conflict(new { error = "An APK build is already in progress. Please wait and try again." });
        }

        try
        {
            var isWindows = RuntimeInformation.IsOSPlatform(OSPlatform.Windows);
            var gradleWrapper = isWindows
                ? Path.Combine(androidRoot, "gradlew.bat")
                : Path.Combine(androidRoot, "gradlew");

            if (!System.IO.File.Exists(gradleWrapper))
            {
                return StatusCode(StatusCodes.Status500InternalServerError, new { error = "Gradle wrapper not found in Android project directory." });
            }

            // Never invoke a shell (UseShellExecute = false) or interpolate user input into arguments
            var startInfo = new ProcessStartInfo
            {
                FileName = gradleWrapper,
                WorkingDirectory = androidRoot,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true,
            };
            startInfo.ArgumentList.Add("assembleDebug");
            startInfo.ArgumentList.Add("--no-daemon");

            var timeoutSeconds = Math.Clamp(_config.GetValue<int?>("Build:TimeoutSeconds") ?? 300, 60, 900);
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(TimeSpan.FromSeconds(timeoutSeconds));

            using var process = new Process { StartInfo = startInfo };
            if (!process.Start())
            {
                return StatusCode(StatusCodes.Status500InternalServerError, new { error = "Failed to start Gradle build process." });
            }

            var stdoutTask = process.StandardOutput.ReadToEndAsync(timeoutCts.Token);
            var stderrTask = process.StandardError.ReadToEndAsync(timeoutCts.Token);

            try
            {
                await process.WaitForExitAsync(timeoutCts.Token);
            }
            catch (OperationCanceledException)
            {
                try { process.Kill(entireProcessTree: true); } catch { /* best-effort cleanup */ }
                return StatusCode(StatusCodes.Status504GatewayTimeout, new { error = "APK build timed out." });
            }

            var stdout = await stdoutTask;
            var stderr = await stderrTask;

            if (process.ExitCode != 0)
            {
                _logger.LogError("Gradle assembleDebug failed (exit {ExitCode}): {Stderr} {StdoutTail}",
                    process.ExitCode,
                    stderr.Length > 1000 ? stderr[^1000..] : stderr,
                    stdout.Length > 1000 ? stdout[^1000..] : stdout);
                return StatusCode(StatusCodes.Status500InternalServerError, new { error = "APK build failed on server. Check server logs." });
            }

            var apkPath = Path.GetFullPath(Path.Combine(
                androidRoot, "app", "build", "outputs", "apk", "debug", "app-debug.apk"));

            // Confine output path strictly inside androidRoot
            if (!apkPath.StartsWith(androidRoot + Path.DirectorySeparatorChar, StringComparison.Ordinal) ||
                !System.IO.File.Exists(apkPath))
            {
                return NotFound(new { error = "Build finished, but app-debug.apk was not found." });
            }

            var stream = new FileStream(apkPath, FileMode.Open, FileAccess.Read, FileShare.Read);
            return File(stream, "application/vnd.android.package-archive", "mizan-health-debug.apk");
        }
        finally
        {
            BuildLock.Release();
        }
    }
}
