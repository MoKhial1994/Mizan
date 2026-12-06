using Microsoft.EntityFrameworkCore;
using MizanHealth.Api.Data;

namespace MizanHealth.Api.Services;

/// <summary>
/// Periodic IHostedService checking for users with FCM tokens who have not synced
/// an activity session in the past 24 hours, sending a gentle sync reminder.
/// </summary>
public class MissingSyncMonitorService : BackgroundService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly FcmNotificationService _fcm;
    private readonly ILogger<MissingSyncMonitorService> _logger;

    public MissingSyncMonitorService(
        IServiceScopeFactory scopeFactory,
        FcmNotificationService fcm,
        ILogger<MissingSyncMonitorService> logger)
    {
        _scopeFactory = scopeFactory;
        _fcm = fcm;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await CheckStaleUsersAsync(stoppingToken);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "MissingSyncMonitorService cycle failed");
            }

            await Task.Delay(TimeSpan.FromHours(6), stoppingToken);
        }
    }

    private async Task CheckStaleUsersAsync(CancellationToken ct)
    {
        using var scope = _scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var cutoff = DateTime.UtcNow.AddHours(-24);

        var staleUsers = await db.Users
            .Where(u => u.FcmDeviceToken != null && u.FcmDeviceToken != "")
            .Where(u => !db.ActivitySessions.Any(s => s.UserId == u.Id && s.SyncedAt >= cutoff))
            .Select(u => new { u.Id, u.FcmDeviceToken })
            .ToListAsync(ct);

        foreach (var u in staleUsers)
        {
            if (string.IsNullOrWhiteSpace(u.FcmDeviceToken)) continue;
            await _fcm.SendPushAsync(
                u.FcmDeviceToken,
                "Sync your daily movement",
                "Open Mizan Health briefly to sync your recent steps and keep your 2,200 kcal balance updated."
            );
        }
    }
}
