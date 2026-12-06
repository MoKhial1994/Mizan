using System.ComponentModel.DataAnnotations;

namespace MizanHealth.Api.Models;

public class AppUser
{
    public int Id { get; set; }
    [Required, EmailAddress] public string Email { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public string? GoogleId { get; set; }
    public string Name { get; set; } = string.Empty;
    public int Age { get; set; } = 32;
    public double HeightCm { get; set; } = 177;
    public double CurrentWeightKg { get; set; } = 130;
    public double TargetWeightKg { get; set; } = 110;
    public int DailyCaloriesTarget { get; set; } = 2200;
    public int DailyProteinTargetG { get; set; } = 160;
    public int DailyCarbsTargetG { get; set; } = 230;
    public int DailyFatTargetG { get; set; } = 70;
    public int DailyWaterTargetMl { get; set; } = 3000;
    public string? FcmDeviceToken { get; set; }
}

public class FoodItem
{
    public int Id { get; set; }
    [Required] public string Name { get; set; } = string.Empty;
    public string NameAr { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public double GramsDefault { get; set; } = 100;
    public string WeightState { get; set; } = "cooked";
    public double Calories { get; set; }
    public double ProteinG { get; set; }
    public double CarbsG { get; set; }
    public double FatG { get; set; }
    public string? Barcode { get; set; }
}

public class MealLog
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public DateOnly Date { get; set; }
    public string MealType { get; set; } = "lunch";
    public string FoodName { get; set; } = string.Empty;
    public double Grams { get; set; }
    public string WeightState { get; set; } = "cooked";
    public double Calories { get; set; }
    public double ProteinG { get; set; }
    public double CarbsG { get; set; }
    public double FatG { get; set; }
    public string? PhotoUrl { get; set; }
    [Required] public string ClientSyncId { get; set; } = Guid.NewGuid().ToString();
}

public class ActivityLog
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public DateOnly Date { get; set; }
    public string ActivityType { get; set; } = "walking";
    public string Title { get; set; } = string.Empty;
    public int DurationMin { get; set; }
    public int CaloriesBurned { get; set; }
    public double DistanceKm { get; set; }
    public int Steps { get; set; }
    public string ImpactLevel { get; set; } = "low";
    [Required] public string ClientSyncId { get; set; } = Guid.NewGuid().ToString();
}

public class ActivitySession
{
    public int Id { get; set; }
    public int UserId { get; set; }
    [Required] public string Type { get; set; } = "walking"; // walking | running | cycling | stationary
    public DateTime StartTime { get; set; }
    public DateTime EndTime { get; set; }
    public int DurationMinutes { get; set; }
    public int Steps { get; set; }
    public double DistanceKm { get; set; }
    public double CaloriesBurned { get; set; }
    public double AvgPaceMinPerKm { get; set; }
    [Required] public string Source { get; set; } = "auto"; // auto | manual
    [Required] public string ClientSyncId { get; set; } = Guid.NewGuid().ToString();
    public DateTime SyncedAt { get; set; } = DateTime.UtcNow;
}

public class GroceryItem
{
    public int Id { get; set; }
    public int UserId { get; set; }
    [Required] public string Name { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public double Quantity { get; set; }
    public string Unit { get; set; } = "kg";
    public double LowStockThreshold { get; set; }
    public DateOnly? ExpiryDate { get; set; }
    public string? Barcode { get; set; }
    [Required] public string ClientSyncId { get; set; } = Guid.NewGuid().ToString();
}

public class RoutineReminder
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Type { get; set; } = string.Empty;
    public string Label { get; set; } = string.Empty;
    public string TimeHhmm { get; set; } = "09:00";
    public bool Enabled { get; set; } = true;
    public int IntervalHours { get; set; }
}
