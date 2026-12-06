using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using MizanHealth.Api.Data;
using MizanHealth.Api.Models;

namespace MizanHealth.Api.Controllers;

[ApiController]
[Authorize]
[Route("api/activities")]
public class ActivitiesController : ControllerBase
{
    private readonly AppDbContext _db;

    public ActivitiesController(AppDbContext db)
    {
        _db = db;
    }

    public record SyncSessionItem(
        string ClientSyncId,
        string Type,
        DateTime StartTime,
        DateTime EndTime,
        int DurationMinutes,
        int Steps,
        double DistanceKm,
        double CaloriesBurned,
        double AvgPaceMinPerKm,
        string Source
    );

    public record SyncActivitiesRequest(List<SyncSessionItem> Sessions);

    [HttpPost("sync")]
    public async Task<IActionResult> SyncBatch([FromBody] SyncActivitiesRequest request, CancellationToken ct)
    {
        var userId = GetUserId();
        if (request.Sessions == null || request.Sessions.Count == 0)
        {
            return Ok(new { syncedIds = Array.Empty<string>() });
        }

        var incomingIds = request.Sessions
            .Select(s => s.ClientSyncId)
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Distinct()
            .ToList();

        var existingMap = await _db.ActivitySessions
            .Where(s => s.UserId == userId && incomingIds.Contains(s.ClientSyncId))
            .ToDictionaryAsync(s => s.ClientSyncId, ct);

        var syncedIds = new List<string>();
        foreach (var item in request.Sessions)
        {
            if (string.IsNullOrWhiteSpace(item.ClientSyncId)) continue;

            if (existingMap.TryGetValue(item.ClientSyncId, out var existing))
            {
                existing.Type = item.Type;
                existing.StartTime = item.StartTime;
                existing.EndTime = item.EndTime;
                existing.DurationMinutes = Math.Max(1, item.DurationMinutes);
                existing.Steps = Math.Max(0, item.Steps);
                existing.DistanceKm = Math.Max(0, item.DistanceKm);
                existing.CaloriesBurned = Math.Max(0, item.CaloriesBurned);
                existing.AvgPaceMinPerKm = Math.Max(0, item.AvgPaceMinPerKm);
                existing.SyncedAt = DateTime.UtcNow;
            }
            else
            {
                _db.ActivitySessions.Add(new ActivitySession
                {
                    UserId = userId,
                    ClientSyncId = item.ClientSyncId,
                    Type = item.Type,
                    StartTime = item.StartTime,
                    EndTime = item.EndTime,
                    DurationMinutes = Math.Max(1, item.DurationMinutes),
                    Steps = Math.Max(0, item.Steps),
                    DistanceKm = Math.Max(0, item.DistanceKm),
                    CaloriesBurned = Math.Max(0, item.CaloriesBurned),
                    AvgPaceMinPerKm = Math.Max(0, item.AvgPaceMinPerKm),
                    Source = item.Source == "manual" ? "manual" : "auto",
                    SyncedAt = DateTime.UtcNow
                });
            }
            syncedIds.Add(item.ClientSyncId);
        }

        await _db.SaveChangesAsync(ct);
        return Ok(new { syncedCount = syncedIds.Count, syncedIds });
    }

    [HttpGet("today")]
    public async Task<IActionResult> GetTodaySummary(CancellationToken ct)
    {
        var userId = GetUserId();
        var todayUtc = DateTime.UtcNow.Date;
        var tomorrowUtc = todayUtc.AddDays(1);

        var sessions = await _db.ActivitySessions
            .Where(s => s.UserId == userId && s.StartTime >= todayUtc && s.StartTime < tomorrowUtc)
            .OrderByDescending(s => s.StartTime)
            .ToListAsync(ct);

        return Ok(new
        {
            date = todayUtc.ToString("yyyy-MM-dd"),
            totalSteps = sessions.Sum(s => s.Steps),
            totalDistanceKm = Math.Round(sessions.Sum(s => s.DistanceKm), 2),
            totalCaloriesBurned = Math.Round(sessions.Sum(s => s.CaloriesBurned), 0),
            totalMinutes = sessions.Sum(s => s.DurationMinutes),
            sessions
        });
    }

    private int GetUserId()
    {
        var raw = User.FindFirstValue(ClaimTypes.NameIdentifier) ?? User.FindFirstValue("sub");
        return int.TryParse(raw, out var id) ? id : throw new UnauthorizedAccessException();
    }
}
