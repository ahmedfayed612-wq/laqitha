-- Starter categories and EXAMPLE campus locations.
-- Locations below are generic placeholders: replace them with your campus's real
-- buildings (from the admin page, or by editing this file) before going live.

insert into categories (slug, name, sort_order) values
  ('electronics', 'إلكترونيات',            1),
  ('phones',      'موبايلات',              2),
  ('wallets',     'محافظ وفلوس',           3),
  ('ids',         'كارنيهات وبطاقات',      4),
  ('keys',        'مفاتيح',                5),
  ('bags',        'شنط',                   6),
  ('books',       'كتب وكشاكيل',           7),
  ('clothes',     'هدوم وإكسسوارات',       8),
  ('other',       'حاجات تانية',           99)
on conflict (slug) do nothing;

insert into campus_locations (slug, name, sort_order) values
  ('main-gate',  'البوابة الرئيسية',  1),
  ('library',    'المكتبة',           2),
  ('cafeteria',  'الكافيتريا',        3),
  ('main-hall',  'المدرج الرئيسي',    4),
  ('labs',       'المعامل',           5),
  ('parking',    'الجراج',            6),
  ('other',      'مكان تاني',         99)
on conflict (slug) do nothing;
