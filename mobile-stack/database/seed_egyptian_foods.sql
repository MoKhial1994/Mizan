-- Idempotent Egyptian Food Database Seed (SQLite / SQL Server compatible)
INSERT OR IGNORE INTO Foods (Name, NameAr, Category, GramsDefault, WeightState, Calories, ProteinG, CarbsG, FatG, Barcode) VALUES
('Grilled Chicken Breast (Cooked)', 'صدور فراخ مشوية', 'Protein', 100, 'cooked', 165, 31.0, 0.0, 3.6, '622100100101'),
('Baked Tilapia / Bulti Fish', 'سمك بلطي مشوي', 'Protein', 100, 'cooked', 128, 26.0, 0.0, 2.7, '622100100103'),
('Canned Tuna in Water (Drained)', 'تونة في ماء', 'Protein', 100, 'ready', 116, 25.5, 0.0, 0.8, '622100100104'),
('Lean Beef / Kofta (Cooked)', 'لحم بقري قليل الدسم', 'Protein', 100, 'cooked', 210, 26.0, 2.0, 10.5, '622100100105'),
('Boiled Whole Egg', 'بيض مسلوق', 'Protein', 55, 'cooked', 78, 6.3, 0.6, 5.3, '622100100106'),
('Gebna Areesh (Cottage Cheese)', 'جبنة قريش', 'Dairy', 100, 'ready', 98, 14.0, 3.5, 2.5, '622100100108'),
('Greek Yogurt (Plain, Low-Fat)', 'زبادي يوناني سادة', 'Dairy', 100, 'ready', 73, 9.5, 4.0, 2.0, '622100100109'),
('Steamed White Rice (Cooked)', 'أرز مصري مطبوخ', 'Carbs', 100, 'cooked', 130, 2.7, 28.0, 0.3, '622100100111'),
('Boiled / Roasted Potatoes', 'بطاطس مسلوقة أو مشوية', 'Carbs', 100, 'cooked', 87, 1.9, 20.0, 0.1, '622100100112'),
('Whole-Wheat Baladi Bread', 'عيش بلدي ردة', 'Carbs', 90, 'ready', 225, 7.5, 45.0, 1.2, '622100100113'),
('Ful Medames (Plain Boiled)', 'فول مدمس سادة', 'Legumes', 100, 'cooked', 110, 7.6, 19.6, 0.5, '622100100115'),
('Baladi Green Salad', 'سلطة خضراء بلدي', 'Vegetables', 200, 'raw', 42, 2.0, 8.5, 0.3, '622100100117'),
('Olive Oil (Measured Teaspoon)', 'زيت زيتون', 'Healthy Fats', 5, 'ready', 45, 0.0, 0.0, 5.0, '622100100121'),
('Roasted Unsalted Peanuts', 'فول سوداني غير مملح', 'Healthy Fats', 15, 'ready', 88, 3.8, 2.5, 7.4, '622100100123'),
('Raw Almonds', 'لوز نيء', 'Healthy Fats', 15, 'ready', 87, 3.2, 3.2, 7.5, '622100100124');
