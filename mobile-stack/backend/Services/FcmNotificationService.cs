using FirebaseAdmin;
using FirebaseAdmin.Messaging;
using Google.Apis.Auth.OAuth2;

namespace MizanHealth.Api.Services;

public class FcmNotificationService
{
    private readonly bool _initialized;

    public FcmNotificationService(IConfiguration config)
    {
        var credPath = config["Firebase:ServiceAccountPath"];
        if (!string.IsNullOrWhiteSpace(credPath) && File.Exists(credPath) && FirebaseApp.DefaultInstance == null)
        {
            FirebaseApp.Create(new AppOptions
            {
                Credential = GoogleCredential.FromFile(credPath)
            });
            _initialized = true;
        }
    }

    public async Task SendPushAsync(string deviceToken, string title, string body, Dictionary<string, string>? data = null)
    {
        if (!_initialized || string.IsNullOrWhiteSpace(deviceToken)) return;

        var message = new Message
        {
            Token = deviceToken,
            Notification = new Notification { Title = title, Body = body },
            Data = data ?? new Dictionary<string, string>()
        };

        await FirebaseMessaging.DefaultInstance.SendAsync(message);
    }
}
