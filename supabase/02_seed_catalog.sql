-- Kate's Original Gadgets — base data (branches + managed catalog).
-- Run AFTER 01_schema.sql. Safe to re-run (existing rows are left untouched).

insert into public.branches (id,name,region,address,hours,phone,badge,pickup_time,is_delivery,active,sort_order) values
  ('delivery','Standard Home Delivery','Delivery','Doorstep shipping via LBC / J&T Express','2-5 Business Days','1-800-KATE-GADGETS','NATIONWIDE','2-5 Days',true,true,0),
  ('greenhills','Kate''s Greenhills Flagship','Metro Manila','2nd Floor, V-Mall, Greenhills Shopping Center, San Juan City','10:00 AM - 8:00 PM Daily','(02) 8721-9842','MAIN HUB','Ready in 2 Hours',false,true,1),
  ('megamall','Kate''s SM Megamall Cyberzone','Metro Manila','4th Floor, Cyberzone, Building B, SM Megamall, Mandaluyong City','10:00 AM - 10:00 PM Daily','(02) 8633-1120','CYBERZONE','Ready in 2 Hours',false,true,2),
  ('moa','Kate''s SM Mall of Asia Store','Metro Manila','2nd Level, North Parking Building, SM Mall of Asia, Pasay City','10:00 AM - 10:00 PM Daily','(02) 8556-0210','POPULAR','Ready in 3 Hours',false,true,3),
  ('sm-lanang','Kate''s SM Lanang Premier Branch','Mindanao','3rd Floor Cyberzone, J.P. Laurel Ave, Lanang, Davao City','10:00 AM - 9:00 PM Daily','(082) 285-8888','DAVAO CITY','Ready in 1 Hour',false,true,4),
  ('abreeza','Kate''s Abreeza Mall Branch','Mindanao','3rd Floor, Tech Wing, Abreeza Mall, J.P. Laurel Ave, Davao City','10:00 AM - 9:00 PM Daily','(082) 321-4470','DAVAO CITY','Ready in 1 Hour',false,true,5),
  ('sm-ecoland','Kate''s SM City Davao (Ecoland)','Mindanao','2nd Floor Cyberzone, Quimpo Blvd, Ecoland, Davao City','10:00 AM - 9:00 PM Daily','(082) 297-7777','DAVAO CITY','Ready in 2 Hours',false,true,6),
  ('cebu','Kate''s SM City Cebu Branch','Visayas','2nd Floor, Cyberzone, SM City Cebu, North Reclamation Area','10:00 AM - 9:00 PM Daily','(032) 231-5589','VISAYAS HUB','Ready in 2 Hours',false,true,7)
on conflict (id) do nothing;

insert into public.products (id,sku,kind,name,category,price,original_price,rating,reviews_count,image,condition,stock,low_at,status,badge,description,specs) values
  ('1','KOG-001','catalog','iPhone 16 (Pre-Owned)','smartphones',45990,49990,4.9,128,'iphone16.webp','Grade A – Like New',4,3,'published','PRE-OWNED','Pre-owned iPhone 16 in excellent condition, store-tested with warranty.',E'Storage: 128GB\nBattery health: 94%\nUnlocked: Yes'),
  ('2','KOG-002','catalog','2025 Apple Watch SE Sport Band (3rd Gen - Starlight)','smartwatches',15490,17990,4.8,184,'kate1.jpg','Brand New',9,3,'published','POPULAR','Apple Watch SE with Sport Band in Starlight.',E'Case: 44mm\nConnectivity: GPS'),
  ('3','KOG-003','catalog','AirPods Max (USB-C - Midnight)','audio',32990,35990,4.9,156,'airpodmax2.webp','Brand New',3,3,'published','NEW','Over-ear headphones with Active Noise Cancellation.',E'Port: USB-C\nColor: Midnight'),
  ('4','KOG-004','catalog','20W USB-C Power Adapter','accessories',990,1290,4.8,230,'20wusbc.webp','Brand New',40,3,'published','SALE','Fast, efficient charging at home or on the go.',E'Output: 20W\nPort: USB-C'),
  ('5','KOG-005','catalog','13-inch iPad Pro M5 (256GB Space Black)','tablets',109990,114990,4.9,88,'ipadprom5.webp','Brand New',2,3,'published','FEATURED','The thinnest iPad with the M5 chip.',E'Chip: M5\nStorage: 256GB\nDisplay: 13-inch'),
  ('6','KOG-006','catalog','AirPods Pro 3','audio',14290,16990,4.9,142,'airpodpro3.webp','Brand New',0,3,'published','SALE','Next-gen ANC with a better fit.',E'ANC: Yes\nCase: USB-C')
on conflict (id) do nothing;
