using Microsoft.EntityFrameworkCore;
using MizanHealth.Api.Models;

namespace MizanHealth.Api.Data;

public class AppDbContext : DbContext
{
    public AppDbContext(DbContextOptions<AppDbContext> options) : base(options) { }

    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<FoodItem> Foods => Set<FoodItem>();
    public DbSet<MealLog> MealLogs => Set<MealLog>();
    public DbSet<ActivityLog> ActivityLogs => Set<ActivityLog>();
    public DbSet<ActivitySession> ActivitySessions => Set<ActivitySession>();
    public DbSet<GroceryItem> GroceryItems => Set<GroceryItem>();
    public DbSet<RoutineReminder> RoutineReminders => Set<RoutineReminder>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<AppUser>().HasIndex(u => u.Email).IsUnique();
        modelBuilder.Entity<AppUser>().HasIndex(u => u.GoogleId).IsUnique();
        modelBuilder.Entity<MealLog>().HasIndex(m => new { m.UserId, m.ClientSyncId }).IsUnique();
        modelBuilder.Entity<ActivityLog>().HasIndex(a => new { a.UserId, a.ClientSyncId }).IsUnique();
        modelBuilder.Entity<ActivitySession>().HasIndex(s => new { s.UserId, s.ClientSyncId }).IsUnique();
        modelBuilder.Entity<GroceryItem>().HasIndex(g => new { g.UserId, g.ClientSyncId }).IsUnique();
    }
}
