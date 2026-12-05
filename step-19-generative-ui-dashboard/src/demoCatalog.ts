export const DEMO_CATEGORIES = [
  "Electronics",
  "Computers and Accessories",
  "Mobile Phones",
  "Clothing",
  "Shoes",
  "Grocery",
  "Food and Beverages",
  "Home and Kitchen",
  "Furniture",
  "Beauty and Personal Care",
  "Health and Fitness",
  "Sports Equipment",
  "Office Supplies",
  "Automotive Accessories",
  "Toys and Games",
  "Industrial Supplies",
] as const;

export type DemoCategory = (typeof DEMO_CATEGORIES)[number];

export type StockStatus = "in_stock" | "low_stock" | "out_of_stock";

export interface DemoProductRecord {
  id: string;
  name: string;
  sku: string;
  category: string;
  description: string;
  unitPrice: number;
  costPrice: number;
  stockQuantity: number;
  minStockLevel: number;
  supplier: string;
  stockStatus: StockStatus;
  selectedForStock: boolean;
  createdAt: string;
  isDemo: true;
}

export interface DemoCustomerRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  city: string;
  segment: "VIP" | "Regular" | "New";
  ordersCount: number;
  totalSpent: number;
  lastOrderAt: string;
  isDemo: true;
}

export interface DemoSupplierRecord {
  id: string;
  name: string;
  contact: string;
  email: string;
  category: string;
  rating: number;
  status: "Active" | "Preferred" | "Review";
  leadTimeDays: number;
  isDemo: true;
}

export interface DemoOrderRecord {
  orderId: string;
  customerId: string;
  customer: string;
  status: "Completed" | "Pending" | "Draft" | "Overdue";
  channel: "Direct" | "Online" | "Partner" | "Retail";
  total: number;
  date: string;
  items: number;
  notes?: string;
  isDemo: true;
}

export interface DemoPurchaseOrderRecord {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  sku: string;
  productName: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
  status: "Draft" | "Ordered" | "Received";
  createdAt: string;
  isDemo: true;
}

export interface DemoInvoiceRecord {
  id: string;
  invoiceNumber: string;
  orderId: string;
  customer: string;
  status: "Paid" | "Pending" | "Overdue";
  amount: number;
  date: string;
  dueDate: string;
  isDemo: true;
}

export function computeStockStatus(stockQuantity: number, minStockLevel: number): StockStatus {
  if (stockQuantity <= 0) return "out_of_stock";
  if (stockQuantity <= minStockLevel) return "low_stock";
  return "in_stock";
}

export const DEMO_SUPPLIERS: DemoSupplierRecord[] = [
  { id: "sup-01", name: "DEMO · Northstar Electronics Co.", contact: "Maya Lin", email: "maya.lin@northstar.example.invalid", category: "Electronics", rating: 4.9, status: "Preferred", leadTimeDays: 3, isDemo: true },
  { id: "sup-02", name: "DEMO · Meridian Computing Supply", contact: "David Okafor", email: "david@meridian.example.invalid", category: "Computers and Accessories", rating: 4.8, status: "Preferred", leadTimeDays: 4, isDemo: true },
  { id: "sup-03", name: "DEMO · Apex Mobility Wholesale", contact: "Sofia Chen", email: "sofia@apexmobility.example.invalid", category: "Mobile Phones", rating: 4.7, status: "Active", leadTimeDays: 5, isDemo: true },
  { id: "sup-04", name: "DEMO · Harbor Apparel Group", contact: "Liam Patel", email: "liam@harborapparel.example.invalid", category: "Clothing", rating: 4.6, status: "Active", leadTimeDays: 6, isDemo: true },
  { id: "sup-05", name: "DEMO · Stride Footwear Distribution", contact: "Elena Rostova", email: "elena@stride.example.invalid", category: "Shoes", rating: 4.7, status: "Active", leadTimeDays: 5, isDemo: true },
  { id: "sup-06", name: "DEMO · Pacific Harvest Foods", contact: "Carlos Mendez", email: "carlos@pacificharvest.example.invalid", category: "Grocery", rating: 4.9, status: "Preferred", leadTimeDays: 2, isDemo: true },
  { id: "sup-07", name: "DEMO · Hearth & Home Goods", contact: "Hannah Brooks", email: "hannah@hearthhome.example.invalid", category: "Home and Kitchen", rating: 4.5, status: "Active", leadTimeDays: 4, isDemo: true },
  { id: "sup-08", name: "DEMO · Timberline Living Supply", contact: "Noah Kim", email: "noah@timberline.example.invalid", category: "Furniture", rating: 4.4, status: "Active", leadTimeDays: 8, isDemo: true },
  { id: "sup-09", name: "DEMO · PureBotanics Wholesale", contact: "Amira Hassan", email: "amira@purebotanics.example.invalid", category: "Beauty and Personal Care", rating: 4.8, status: "Preferred", leadTimeDays: 3, isDemo: true },
  { id: "sup-10", name: "DEMO · Summit Athletics Direct", contact: "Jake Turner", email: "jake@summitathletics.example.invalid", category: "Health and Fitness", rating: 4.6, status: "Active", leadTimeDays: 4, isDemo: true },
  { id: "sup-11", name: "DEMO · Metro Office & Stationery", contact: "Rachel Green", email: "rachel@metrooffice.example.invalid", category: "Office Supplies", rating: 4.7, status: "Preferred", leadTimeDays: 2, isDemo: true },
  { id: "sup-12", name: "DEMO · Vanguard Industrial & Auto", contact: "Omar Farooq", email: "omar@vanguardind.example.invalid", category: "Industrial Supplies", rating: 4.5, status: "Review", leadTimeDays: 7, isDemo: true },
];

type RawCatalogEntry = [
  prefix: string,
  category: DemoCategory,
  supplierIndex: number,
  items: Array<[name: string, description: string, unitPrice: number, costPrice: number, stock: number, minStock: number]>,
];

const CATALOG_SPEC: RawCatalogEntry[] = [
  [
    "ELC",
    "Electronics",
    0,
    [
      ["4K Smart LED TV 55-Inch", "Ultra-HD HDR10 commercial display panel with smart streaming.", 549.99, 365.00, 18, 6],
      ["Active Noise-Canceling Headphones", "Over-ear Bluetooth 5.3 headphones with 40-hour battery.", 179.00, 96.00, 42, 12],
      ["Portable Bluetooth Party Speaker", "Water-resistant 60W stereo speaker with deep bass driver.", 129.50, 71.00, 7, 10],
      ["Smart Wi-Fi Security Camera", "1080p indoor/outdoor night-vision camera with motion alerts.", 64.99, 33.50, 55, 15],
      ["4K Action Camera Kit", "Stabilized waterproof camera with helmet and handlebar mounts.", 199.00, 114.00, 0, 8],
      ["Compact Soundbar 2.1 Channel", "Wireless subwoofer soundbar with HDMI ARC and optical input.", 219.00, 130.00, 14, 5],
      ["Digital Laser Projector", "Portable 1080p native mini projector with auto-keystone.", 289.00, 172.00, 5, 6],
      ["Smart Thermostat Pro", "Programmable Wi-Fi thermostat with room occupancy sensors.", 149.00, 84.00, 26, 10],
      ["Surge-Protected Smart Power Strip", "6-outlet Wi-Fi surge protector with 4 USB fast ports.", 39.99, 19.50, 84, 20],
      ["1080p Dash Cam Dual Lens", "Front and cabin loop-recording dash camera with GPS.", 119.00, 64.00, 19, 8],
    ],
  ],
  [
    "CMP",
    "Computers and Accessories",
    1,
    [
      ["15.6-Inch Business Laptop Pro", "16GB RAM, 512GB NVMe SSD, aluminum chassis productivity laptop.", 899.00, 640.00, 11, 5],
      ["27-Inch QHD IPS Monitor", "2560x1440 frameless monitor with USB-C 65W power delivery.", 319.00, 210.00, 22, 8],
      ["Mechanical Tactile Keyboard", "Hot-swappable RGB wireless mechanical keyboard with PBT keycaps.", 109.00, 58.00, 34, 10],
      ["Ergonomic Vertical Wireless Mouse", "Dual-mode Bluetooth/2.4GHz precision optical mouse.", 49.99, 23.00, 6, 12],
      ["USB-C 11-in-1 Docking Station", "Dual 4K HDMI, Gigabit Ethernet, SD card, and 100W PD pass-through.", 79.50, 39.00, 47, 15],
      ["1TB Portable NVMe SSD", "Rugged USB 3.2 Gen 2 external drive up to 1050MB/s.", 114.99, 68.00, 0, 10],
      ["1080p Autofocus Conference Webcam", "Wide-angle ring-light webcam with dual noise-canceling mics.", 69.00, 34.00, 31, 10],
      ["Wi-Fi 6E Mesh Router Pack", "Tri-band 3-pack whole-office mesh wireless system.", 279.00, 178.00, 9, 6],
      ["Adjustable Aluminum Laptop Stand", "Foldable ventilated riser supporting 10 to 17 inch laptops.", 34.99, 14.50, 76, 20],
      ["Cat6A Shielded Patch Cable 10-Pack", "Snagless 10Gbps copper Ethernet cables, 6ft bundle.", 29.99, 12.00, 95, 25],
    ],
  ],
  [
    "MOB",
    "Mobile Phones",
    2,
    [
      ["ApexPhone 15 Pro 256GB", "6.3-inch OLED 120Hz unlocked 5G smartphone with triple camera.", 949.00, 710.00, 14, 6],
      ["ApexPhone 15 Lite 128GB", "6.1-inch OLED unlocked 5G smartphone with all-day battery.", 549.00, 395.00, 27, 10],
      ["GalaxyPulse S9 Ultra 512GB", "6.8-inch AMOLED flagship smartphone with stylus support.", 1099.00, 825.00, 4, 5],
      ["TerraPhone Rugged 5G", "IP68 drop-proof field smartphone with 6000mAh battery.", 429.00, 285.00, 16, 6],
      ["MagSnap 15W Wireless Charger Pad", "Qi2 magnetic fast-charging stand with braided USB-C cable.", 39.99, 17.50, 63, 20],
      ["20000mAh PD Fast Power Bank", "Dual USB-C 45W portable battery pack with digital readout.", 54.99, 27.00, 48, 15],
      ["Aramid Fiber MagCase", "Slim shock-absorbing magnetic phone case for 6.3-inch models.", 34.99, 11.50, 0, 25],
      ["Tempered Glass Screen Protector 3-Pack", "9H anti-fingerprint glass with alignment tray.", 18.99, 4.50, 140, 30],
      ["True Wireless Earbuds Pro", "Active noise-canceling earbuds with wireless charging case.", 129.00, 64.00, 8, 12],
      ["65W GaN Dual-Port Wall Adapter", "Compact gallium nitride fast charger for phones and tablets.", 44.99, 20.00, 52, 15],
    ],
  ],
  [
    "CLT",
    "Clothing",
    3,
    [
      ["Organic Cotton Crewneck Tee", "Heavyweight 220gsm combed cotton t-shirt, pre-shrunk.", 24.99, 9.50, 120, 30],
      ["Water-Resistant Commuter Jacket", "Breathable 3-layer shell jacket with sealed seams.", 119.00, 54.00, 28, 10],
      ["Stretch Chino Work Pants", "Slim-straight wrinkle-resistant twill trousers.", 59.99, 26.00, 46, 15],
      ["Merino Wool Quarter-Zip Sweater", "Fine-knit temperature-regulating pullover sweater.", 89.00, 41.00, 9, 12],
      ["Fleece Zip-Up Utility Hoodie", "Brushed heavyweight cotton-poly fleece hoodie.", 54.99, 23.00, 64, 20],
      ["Moisture-Wicking Performance Polo", "UPF 40+ athletic knit polo shirt for team uniforms.", 34.99, 14.00, 88, 25],
      ["Quilted Insulated Vest", "Lightweight packable recycled-fill puffer vest.", 69.00, 31.00, 0, 10],
      ["Classic Selvedge Denim Jeans", "Mid-rise straight-leg 13oz stretch denim jeans.", 74.99, 34.00, 35, 12],
      ["Thermal Baselayer Top", "Brushed micro-grid long-sleeve cold weather base layer.", 39.99, 16.50, 41, 15],
      ["Packable Rain Poncho", "Ripstop waterproof travel poncho with storage pouch.", 29.99, 11.00, 52, 15],
    ],
  ],
  [
    "SHO",
    "Shoes",
    4,
    [
      ["CloudStride Road Running Shoes", "Cushioned responsive foam running shoes with breathable mesh.", 129.00, 59.00, 32, 12],
      ["Steel-Toe Warehouse Work Boots", "Slip-resistant waterproof leather safety boots.", 149.00, 74.00, 18, 8],
      ["Classic Leather Court Sneakers", "Low-top full-grain leather everyday lifestyle sneakers.", 94.99, 42.00, 44, 15],
      ["TrailGrip Waterproof Hiking Shoes", "Lugged rubber outsole trail shoes with gusseted tongue.", 139.00, 67.00, 6, 10],
      ["Memory Foam Slip-On Loafers", "Lightweight travel canvas loafers with cushioned insole.", 64.99, 28.00, 29, 10],
      ["All-Weather Chelsea Rain Boots", "Vulcanized rubber pull-on boots with traction sole.", 79.99, 36.00, 0, 8],
      ["Cross-Training Studio Sneakers", "Flat-heel stability trainers for gym and turf workouts.", 109.00, 49.00, 25, 10],
      ["Orthotic Recovery Slide Sandals", "Contoured EVA arch-support post-workout slides.", 39.99, 15.00, 58, 15],
      ["Dress Derby Oxford Shoes", "Burnished calfskin lace-up dress shoes with padded collar.", 159.00, 78.00, 14, 6],
      ["Insulated Winter Snow Boots", "200g Thinsulate winter boots with ice-grip sole.", 134.99, 64.00, 11, 8],
    ],
  ],
  [
    "GRC",
    "Grocery",
    5,
    [
      ["Extra Virgin Olive Oil 1L", "Cold-pressed single-estate Mediterranean olive oil.", 18.99, 10.50, 74, 20],
      ["Organic Rolled Oats 2kg Bag", "Whole-grain gluten-free rolled oats in resealable pouch.", 9.49, 4.60, 110, 30],
      ["Raw Wildflower Honey 750g", "Unfiltered raw floral honey in glass jar.", 14.99, 7.80, 48, 15],
      ["Jasmine White Rice 5kg", "Fragrant long-grain jasmine rice bulk pantry sack.", 16.50, 9.20, 38, 15],
      ["Artisan Sea Salt Grinder Set", "Coarse Mediterranean sea salt and black peppercorn duo.", 12.99, 5.90, 9, 15],
      ["Organic Almond Butter 450g", "Roasted unsweetened creamy stone-ground almond butter.", 11.99, 6.40, 0, 12],
      ["Italian San Marzano Tomatoes 6-Pack", "Whole peeled plum tomatoes in rich puree, 6x400g.", 21.00, 11.40, 42, 12],
      ["Bronze-Die Spaghetti 12-Pack", "Durum wheat semolina pasta case for retail and pantry.", 26.40, 13.80, 33, 10],
      ["Organic Chia Seeds 1kg", "Nutrient-dense black chia seeds rich in omega-3.", 13.49, 6.80, 57, 15],
      ["Pure Maple Syrup Grade A 500ml", "Single-origin amber rich maple syrup.", 15.99, 8.90, 24, 10],
    ],
  ],
  [
    "FNB",
    "Food and Beverages",
    5,
    [
      ["Single-Origin Arabica Coffee 1kg", "Whole-bean medium roast Colombian coffee, tasting notes cocoa.", 24.50, 11.25, 62, 20],
      ["Barista Oat Beverage 12-Pack", "Creamy unsweetened oat milk cartons, shelf-stable 1L.", 36.00, 19.80, 10, 14],
      ["Organic Matcha Green Tea Tin", "Ceremonial grade stone-ground Japanese matcha, 100g.", 28.00, 13.50, 31, 10],
      ["Sparkling Citrus Mineral Water 24-Pack", "Zero-calorie natural mineral water with yuzu and lime.", 22.99, 11.50, 45, 15],
      ["Artisan Dark Chocolate Bars 10-Pack", "72% single-origin cacao fair-trade chocolate case.", 34.00, 17.50, 0, 10],
      ["Roasted Salted Pistachios 1kg", "California shell-on dry-roasted pistachios.", 19.99, 11.20, 29, 10],
      ["Cold-Pressed Ginger Turmeric Shots 12-Pack", "Organic immunity wellness juice shots, 60ml each.", 32.00, 16.50, 19, 10],
      ["Spiced Chai Concentrate 6-Pack", "Black tea, cardamom, cinnamon, and ginger concentrate.", 29.50, 14.90, 22, 8],
      ["Sea Salt Kettle Potato Chips 24-Pack", "Small-batch crunchy kettle chips, 42g grab bags.", 24.00, 12.20, 54, 15],
      ["English Breakfast Loose Leaf Tea 500g", "Malted Assam and Ceylon black tea tin.", 18.50, 8.40, 41, 12],
    ],
  ],
  [
    "HMK",
    "Home and Kitchen",
    6,
    [
      ["Digital Air Fryer 6-Quart", "Stainless basket air fryer with 8 one-touch presets.", 119.00, 62.00, 24, 8],
      ["Enameled Cast Iron Dutch Oven 5.5Qt", "Heavy-duty oven-safe stew and bread baking pot.", 89.99, 44.00, 15, 6],
      ["Precision Espresso Coffee Grinder", "Conical burr grinder with 38 micro-step settings.", 139.00, 74.00, 7, 10],
      ["Bamboo Cutting Board 3-Piece Set", "Juice-groove organic bamboo prep boards.", 29.99, 12.50, 68, 20],
      ["Stainless Electric Gooseneck Kettle", "Variable temperature pour-over kettle 1.0L.", 64.99, 31.00, 0, 10],
      ["HEPA H13 Room Air Purifier", "Quiet 3-stage filtration for rooms up to 450 sq ft.", 149.00, 79.00, 19, 8],
      ["Borosilicate Glass Food Containers 10-Pack", "Leakproof snap-lock meal prep containers.", 39.99, 18.00, 47, 15],
      ["Egyptian Cotton Bath Towel 4-Piece Set", "650gsm plush quick-dry hotel bath towels.", 59.99, 26.50, 36, 12],
      ["Non-Stick Ceramic Frying Pan 12-Inch", "PFOA-free heavy-base induction skillet with lid.", 44.99, 21.00, 52, 15],
      ["Cordless Stick Vacuum Cleaner", "Lightweight cyclonic stick vac with LED floor head.", 199.00, 108.00, 12, 6],
    ],
  ],
  [
    "FRN",
    "Furniture",
    7,
    [
      ["Electric Dual-Motor Standing Desk", "60x30 inch oak-laminate height-adjustable desk frame.", 399.00, 235.00, 12, 5],
      ["Ergonomic Mesh Task Chair", "Breathable lumbar-support office chair with 3D armrests.", 269.00, 148.00, 19, 6],
      ["Solid Walnut Bookshelf 5-Tier", "Modern open-frame shelving unit for studio or office.", 219.00, 118.00, 4, 5],
      ["Mid-Century Accent Armchair", "Upholstered linen lounge chair with solid ash legs.", 289.00, 156.00, 8, 4],
      ["Modular Storage Cube Bench", "Entryway bench with 3 woven pull-out bins.", 139.00, 72.00, 16, 6],
      ["Round Bistro Dining Table", "36-inch matte white tabletop with beechwood pedestal.", 249.00, 134.00, 0, 4],
      ["Rolling 3-Drawer File Cabinet", "Lockable powder-coated steel under-desk pedestal.", 149.00, 78.00, 27, 8],
      ["Velvet Bar Stool Set of 2", "Counter-height cushioned stools with brass footrest.", 189.00, 98.00, 14, 5],
      ["Foldable Guest Conference Table", "6-foot flip-top mobile training table on locking casters.", 329.00, 182.00, 9, 4],
      ["Acoustic Felt Desk Divider Panel", "48-inch clamp-on privacy and sound-dampening panel.", 79.99, 37.00, 31, 10],
    ],
  ],
  [
    "BPC",
    "Beauty and Personal Care",
    8,
    [
      ["Hyaluronic Hydrating Face Serum 50ml", "Fragrance-free multi-molecular moisture barrier serum.", 32.00, 11.50, 64, 20],
      ["Vitamin C Brightening Moisturizer", "Daily antioxidant face cream with ceramides, 75ml.", 29.50, 10.80, 49, 15],
      ["Sonic Electric Toothbrush Kit", "Rechargeable 5-mode toothbrush with 4 replacement heads.", 69.99, 29.00, 8, 12],
      ["Argan & Keratin Repair Shampoo 500ml", "Sulfate-free nourishing salon shampoo.", 22.00, 8.20, 73, 20],
      ["Mineral Broad-Spectrum SPF 50 Lotion", "Reef-safe non-greasy zinc oxide daily sunscreen.", 24.99, 9.60, 0, 15],
      ["Ionic Fast-Dry Hair Dryer", "1875W lightweight salon hair dryer with diffuser.", 89.00, 41.00, 21, 8],
      ["Botanical Shea Body Butter 300g", "Whipped organic shea and jojoba skin cream.", 19.99, 7.40, 56, 15],
      ["Precision Stainless Grooming Kit", "Cordless waterproof beard and hair trimmer set.", 54.99, 24.00, 33, 10],
      ["Eucalyptus Essential Oil Diffuser Set", "Ultrasonic 300ml aroma diffuser with 3 pure oils.", 39.99, 17.50, 42, 12],
      ["Activated Charcoal Detox Clay Mask", "Pore-refining kaolin and bamboo charcoal mask, 150ml.", 21.00, 7.90, 38, 12],
    ],
  ],
  [
    "HNF",
    "Health and Fitness",
    9,
    [
      ["Adjustable Cast Iron Dumbbell Pair", "5 to 52.5 lb quick-dial adjustable dumbbell set.", 299.00, 175.00, 14, 5],
      ["High-Density Natural Cork Yoga Mat", "Non-slip 6mm eco-friendly alignment yoga mat.", 54.99, 24.00, 47, 15],
      ["Deep Tissue Percussion Massage Gun", "Brushless quiet percussive massager with 6 heads.", 119.00, 55.00, 6, 10],
      ["Smart Body Composition Scale", "Bluetooth bio-impedance scale syncing 13 body metrics.", 44.99, 19.50, 39, 12],
      ["Fabric Resistance Loop Bands 5-Pack", "Color-coded light-to-heavy glute and mobility bands.", 24.99, 8.80, 86, 20],
      ["Whey Isolate Protein Powder 2kg", "27g protein per scoop, vanilla bean low-sugar tub.", 64.99, 34.00, 0, 10],
      ["Electrolyte Hydration Powder 30-Stick", "Zero-sugar sodium, potassium, magnesium drink mix.", 29.99, 12.80, 58, 15],
      ["Insulated Stainless Water Bottle 32oz", "Double-wall vacuum flask with chug and straw lids.", 27.99, 10.50, 92, 25],
      ["Digital Wrist Blood Pressure Monitor", "Clinical accuracy automated cuff with 120-reading memory.", 49.99, 22.00, 23, 8],
      ["Weighted Speed Jump Rope", "Ball-bearing aluminum handles with dual steel cables.", 22.99, 8.50, 61, 15],
    ],
  ],
  [
    "SPT",
    "Sports Equipment",
    9,
    [
      ["Carbon Fiber Pickleball Paddle Set", "2 USAPA-grade raw carbon paddles, 4 balls, carry bag.", 119.00, 56.00, 26, 8],
      ["Pro Match Composite Basketball", "Official size 7 indoor/outdoor moisture-grip basketball.", 44.99, 19.00, 43, 12],
      ["FIFA-Quality Match Soccer Ball", "Thermally bonded seamless polyurethane size 5 ball.", 39.99, 17.00, 5, 10],
      ["Aluminum Folding Camping & Sideline Chair", "Heavy-duty 350lb capacity chair with cooler pouch.", 49.99, 22.50, 34, 10],
      ["Tour-Grade Golf Alignment Mat & Putters", "10ft indoor velvet putting green with ball return.", 79.99, 38.00, 17, 6],
      ["Anti-Fog Polarized Swim Goggles 2-Pack", "UV-shielded wide-view competition swim goggles.", 24.99, 9.20, 0, 15],
      ["Collapsible Pop-Up Soccer Goal Pair", "4x3ft fiberglass frame training goals with stakes.", 64.99, 30.00, 19, 6],
      ["Padded Boxing Heavy Bag Gloves 14oz", "Breathable synthetic leather sparring & bag gloves.", 54.99, 24.50, 28, 10],
      ["Hydration Cycling Backpack 12L", "Aerodynamic trail pack with 2L BPA-free bladder.", 69.99, 33.00, 15, 6],
      ["6-Cone Agility Ladder Training Kit", "12-rung speed ladder, 10 disc cones, resistance chute.", 34.99, 14.50, 48, 12],
    ],
  ],
  [
    "OFS",
    "Office Supplies",
    10,
    [
      ["Thermal Shipping Label Printer", "High-speed 4x6 USB/Bluetooth warehouse label printer.", 149.00, 82.00, 21, 8],
      ["4x6 Direct Thermal Labels 1000-Roll", "Perforated weather-resistant shipping labels, 2-pack.", 28.99, 12.50, 88, 25],
      ["Magnetic Glass Dry-Erase Board 48x36", "Frameless tempered white writing board with marker tray.", 139.00, 74.00, 7, 8],
      ["Heavy-Duty Cross-Cut Paper Shredder", "12-sheet P-4 security shredder with 5-gallon bin.", 94.99, 48.00, 16, 6],
      ["Recycled Copy Paper 5-Ream Case", "92-bright 20lb FSC-certified multipurpose printer paper.", 42.99, 24.00, 64, 20],
      ["Fine-Point Gel Pens 36-Count Box", "Quick-dry 0.5mm black archival ink office pens.", 19.99, 7.80, 115, 30],
      ["Hanging File Folders 50-Pack", "Reinforced letter-size manila folders with tabs.", 24.99, 10.50, 0, 15],
      ["Wireless Barcode Scanner 2D/QR", "Handheld warehouse USB cradle + Bluetooth scanner.", 79.99, 39.00, 29, 10],
      ["Desktop Dual-Monitor Arm Mount", "Gas-spring articulating VESA mount up to 32 inches.", 69.99, 32.00, 34, 10],
      ["Clear Packing Tape 12-Roll Case", "2.7mil heavy-duty carton sealing tape, 60 yards each.", 32.00, 15.00, 72, 20],
    ],
  ],
  [
    "AUT",
    "Automotive Accessories",
    11,
    [
      ["2000A Lithium Car Jump Starter", "Portable battery booster for up to 8.0L gas / 6.0L diesel.", 99.99, 52.00, 22, 8],
      ["Digital Cordless Tire Inflator", "150 PSI auto-shutoff portable air compressor.", 54.99, 26.00, 38, 12],
      ["All-Weather TPE Floor Mat Set", "Laser-measured heavy-duty 4-piece cabin floor liners.", 89.99, 44.00, 6, 8],
      ["Magnetic Vent Car Phone Mount", "Locking metal hook MagSafe-compatible car mount.", 24.99, 9.50, 74, 20],
      ["Ceramic Spray Coating 500ml", "SiO2 hydrophobic exterior paint sealant and gloss booster.", 22.99, 8.90, 51, 15],
      ["Microfiber Detailing Towels 12-Pack", "Edgeless 500gsm plush car drying and buffing cloths.", 21.99, 8.50, 0, 20],
      ["OBD2 Bluetooth Diagnostic Scanner", "Live engine sensor & fault-code reader for iOS/Android.", 39.99, 17.50, 31, 10],
      ["Trunk Cargo Organizer Collapsible", "Waterproof 3-compartment non-slip SUV storage bin.", 34.99, 15.00, 44, 12],
      ["LED Roadside Emergency Flare 3-Pack", "Magnetic crush-proof rechargeable warning beacons.", 29.99, 12.50, 27, 10],
      ["HEPA Cabin Air Filter Twin-Pack", "Activated carbon odor-blocking replacement cabin filters.", 26.99, 11.20, 49, 15],
    ],
  ],
  [
    "TOY",
    "Toys and Games",
    3,
    [
      ["Magnetic Building Tiles 120-Piece", "STEM translucent geometric construction set with storage bin.", 49.99, 22.00, 42, 12],
      ["Strategy Board Game: Harbor Traders", "2-5 player resource trading and route-building board game.", 44.99, 20.00, 28, 10],
      ["Programmable STEM Coding Robot", "App-free block-coding educational rover for ages 6+.", 79.99, 39.00, 5, 8],
      ["1000-Piece National Parks Puzzle", "Matte linen-finish precision interlocking jigsaw puzzle.", 22.99, 9.00, 65, 15],
      ["Brushless 4WD RC Off-Road Truck", "1:16 scale all-terrain remote control truck with 2 batteries.", 109.00, 58.00, 14, 6],
      ["Wooden Train & City Track 80-Piece", "Beechwood railway track, bridges, and magnetic train cars.", 54.99, 25.00, 0, 8],
      ["Deluxe Acrylic Art Studio Case", "145-piece wooden carrying case with pastels and brushes.", 39.99, 17.50, 33, 10],
      ["Family Trivia Card Game 500-Cards", "Fast-paced general knowledge party card game.", 19.99, 7.20, 77, 20],
      ["Solar System Motorized Planetarium", "Illuminated spinning tabletop astronomy model kit.", 34.99, 15.50, 23, 8],
      ["Outdoor Giant Wooden Tumbling Tower", "54 pine blocks stacking up to 4.5ft with carry tote.", 59.99, 27.00, 19, 6],
    ],
  ],
  [
    "IND",
    "Industrial Supplies",
    11,
    [
      ["Nitrile Powder-Free Work Gloves 100-Box", "6-mil textured chemical-resistant industrial gloves, Large.", 19.99, 9.50, 130, 35],
      ["20V Brushless Cordless Impact Driver", "1/4-inch hex high-torque impact kit with 4.0Ah battery.", 159.00, 88.00, 17, 6],
      ["Steel Rolling Utility Cart 3-Tier", "450lb capacity powder-coated shop service cart.", 129.00, 69.00, 8, 8],
      ["ANSI Z87.1 Anti-Fog Safety Goggles 12-Pack", "Wrap-around scratch-resistant warehouse eye protection.", 36.00, 15.50, 54, 15],
      ["Digital Platform Shipping Scale 400lb", "Stainless steel postal & freight scale with remote LCD.", 74.99, 38.00, 0, 6],
      ["Heavy-Duty Stretch Pallet Wrap 4-Pack", "18-inch x 1500ft 80-gauge clear warehouse film rolls.", 68.00, 36.00, 29, 10],
      ["Lockout Tagout Safety Padlock Kit", "OSHA-compliant 24-piece electrical LOTO station.", 89.99, 44.00, 15, 6],
      ["50ft Retractable Extension Cord Reel", "12AWG heavy-duty triple-tap shop power reel.", 84.99, 45.00, 22, 8],
      ["Industrial Spill Containment Kit 20-Gal", "Universal oil and chemical absorbent pads & socks drum.", 114.00, 61.00, 11, 5],
      ["Laser Distance Measurer 165ft", "IP54 backlit digital laser tape with area/volume calc.", 49.99, 23.00, 37, 10],
    ],
  ],
];

export const SEED_PRODUCTS: DemoProductRecord[] = (() => {
  const result: DemoProductRecord[] = [];
  let index = 1;
  for (const [prefix, category, supplierIndex, items] of CATALOG_SPEC) {
    const supplierName = DEMO_SUPPLIERS[supplierIndex]?.name ?? "DEMO · Northstar Electronics Co.";
    items.forEach(([name, description, unitPrice, costPrice, stockQuantity, minStockLevel], itemIdx) => {
      const seq = String(index).padStart(3, "0");
      const catSeq = String(itemIdx + 1).padStart(3, "0");
      const dayOffset = (index * 2) % 90;
      const created = new Date(Date.UTC(2026, 8, 1 + dayOffset)).toISOString().slice(0, 10);
      result.push({
        id: `demo-prod-${seq}`,
        name,
        sku: `DEMO-${prefix}-${catSeq}`,
        category,
        description: `${description} (Demo catalog item)`,
        unitPrice,
        costPrice,
        stockQuantity,
        minStockLevel,
        supplier: supplierName,
        stockStatus: computeStockStatus(stockQuantity, minStockLevel),
        selectedForStock: stockQuantity <= minStockLevel || index % 7 === 0,
        createdAt: created,
        isDemo: true,
      });
      index++;
    });
  }
  return result;
})();

export const DEMO_CUSTOMERS: DemoCustomerRecord[] = [
  { id: "demo-cust-01", name: "DEMO · Greenway Grocers", email: "buyer+greenway@example.invalid", phone: "+1-503-555-0141", city: "Portland", segment: "VIP", ordersCount: 14, totalSpent: 12840.50, lastOrderAt: "2026-12-02", isDemo: true },
  { id: "demo-cust-02", name: "DEMO · Alder Street Market", email: "purchasing@aldermarket.example.invalid", phone: "+1-206-555-0192", city: "Seattle", segment: "VIP", ordersCount: 11, totalSpent: 9420.00, lastOrderAt: "2026-12-01", isDemo: true },
  { id: "demo-cust-03", name: "DEMO · Field & Foundry Supply", email: "orders@fieldfoundry.example.invalid", phone: "+1-604-555-0118", city: "Vancouver", segment: "VIP", ordersCount: 9, totalSpent: 8115.25, lastOrderAt: "2026-11-28", isDemo: true },
  { id: "demo-cust-04", name: "DEMO · Cascade Office Hub", email: "procurement@cascadehub.example.invalid", phone: "+1-415-555-0133", city: "San Francisco", segment: "Regular", ordersCount: 6, totalSpent: 4390.00, lastOrderAt: "2026-11-25", isDemo: true },
  { id: "demo-cust-05", name: "DEMO · Summit Fitness Collective", email: "gear@summitfit.example.invalid", phone: "+1-303-555-0174", city: "Denver", segment: "Regular", ordersCount: 5, totalSpent: 3680.40, lastOrderAt: "2026-11-21", isDemo: true },
  { id: "demo-cust-06", name: "DEMO · Harborview Pharmacy & Care", email: "stock@harborview.example.invalid", phone: "+1-619-555-0165", city: "San Diego", segment: "Regular", ordersCount: 7, totalSpent: 4920.80, lastOrderAt: "2026-11-19", isDemo: true },
  { id: "demo-cust-07", name: "DEMO · Ironworks Logistics", email: "ops@ironworks.example.invalid", phone: "+1-312-555-0188", city: "Chicago", segment: "VIP", ordersCount: 12, totalSpent: 11250.00, lastOrderAt: "2026-11-30", isDemo: true },
  { id: "demo-cust-08", name: "DEMO · Beacon Home Studio", email: "buyers@beaconhome.example.invalid", phone: "+1-512-555-0129", city: "Austin", segment: "Regular", ordersCount: 4, totalSpent: 2840.00, lastOrderAt: "2026-11-15", isDemo: true },
  { id: "demo-cust-09", name: "DEMO · Metro Auto Care", email: "parts@metroauto.example.invalid", phone: "+1-404-555-0156", city: "Atlanta", segment: "Regular", ordersCount: 5, totalSpent: 3190.75, lastOrderAt: "2026-11-12", isDemo: true },
  { id: "demo-cust-10", name: "DEMO · BrightSpark Learning Toys", email: "orders@brightspark.example.invalid", phone: "+1-617-555-0147", city: "Boston", segment: "New", ordersCount: 2, totalSpent: 1140.00, lastOrderAt: "2026-11-27", isDemo: true },
  { id: "demo-cust-11", name: "DEMO · Horizon Tech Resellers", email: "sourcing@horizontech.example.invalid", phone: "+1-408-555-0199", city: "San Jose", segment: "New", ordersCount: 2, totalSpent: 2650.00, lastOrderAt: "2026-12-03", isDemo: true },
  { id: "demo-cust-12", name: "DEMO · BlueRidge Outfitters", email: "purchasing@blueridge.example.invalid", phone: "+1-828-555-0112", city: "Asheville", segment: "New", ordersCount: 1, totalSpent: 840.00, lastOrderAt: "2026-11-29", isDemo: true },
];

export const DEMO_ORDERS: DemoOrderRecord[] = [
  { orderId: "DEMO-ORD-1016", customerId: "demo-cust-11", customer: "DEMO · Horizon Tech Resellers", status: "Completed", channel: "Direct", total: 2697.00, date: "2026-12-03", items: 3, isDemo: true },
  { orderId: "DEMO-ORD-1015", customerId: "demo-cust-01", customer: "DEMO · Greenway Grocers", status: "Completed", channel: "Online", total: 1485.50, date: "2026-12-02", items: 14, isDemo: true },
  { orderId: "DEMO-ORD-1014", customerId: "demo-cust-02", customer: "DEMO · Alder Street Market", status: "Pending", channel: "Direct", total: 964.00, date: "2026-12-01", items: 8, isDemo: true },
  { orderId: "DEMO-ORD-1013", customerId: "demo-cust-07", customer: "DEMO · Ironworks Logistics", status: "Completed", channel: "Partner", total: 3180.00, date: "2026-11-30", items: 12, isDemo: true },
  { orderId: "DEMO-ORD-1012", customerId: "demo-cust-12", customer: "DEMO · BlueRidge Outfitters", status: "Pending", channel: "Online", total: 840.00, date: "2026-11-29", items: 6, isDemo: true },
  { orderId: "DEMO-ORD-1011", customerId: "demo-cust-03", customer: "DEMO · Field & Foundry Supply", status: "Completed", channel: "Retail", total: 2140.25, date: "2026-11-28", items: 9, isDemo: true },
  { orderId: "DEMO-ORD-1010", customerId: "demo-cust-10", customer: "DEMO · BrightSpark Learning Toys", status: "Draft", channel: "Online", total: 649.90, date: "2026-11-27", items: 10, isDemo: true },
  { orderId: "DEMO-ORD-1009", customerId: "demo-cust-04", customer: "DEMO · Cascade Office Hub", status: "Completed", channel: "Direct", total: 1795.00, date: "2026-11-25", items: 11, isDemo: true },
  { orderId: "DEMO-ORD-1008", customerId: "demo-cust-05", customer: "DEMO · Summit Fitness Collective", status: "Completed", channel: "Online", total: 1320.40, date: "2026-11-21", items: 7, isDemo: true },
  { orderId: "DEMO-ORD-1007", customerId: "demo-cust-06", customer: "DEMO · Harborview Pharmacy & Care", status: "Overdue", channel: "Partner", total: 1120.80, date: "2026-11-10", items: 15, isDemo: true },
  { orderId: "DEMO-ORD-1006", customerId: "demo-cust-08", customer: "DEMO · Beacon Home Studio", status: "Completed", channel: "Retail", total: 1640.00, date: "2026-10-24", items: 6, isDemo: true },
  { orderId: "DEMO-ORD-1005", customerId: "demo-cust-09", customer: "DEMO · Metro Auto Care", status: "Completed", channel: "Direct", total: 1290.75, date: "2026-10-16", items: 9, isDemo: true },
  { orderId: "DEMO-ORD-1004", customerId: "demo-cust-01", customer: "DEMO · Greenway Grocers", status: "Completed", channel: "Online", total: 2210.00, date: "2026-09-22", items: 18, isDemo: true },
  { orderId: "DEMO-ORD-1003", customerId: "demo-cust-07", customer: "DEMO · Ironworks Logistics", status: "Completed", channel: "Partner", total: 2890.00, date: "2026-09-09", items: 10, isDemo: true },
  { orderId: "DEMO-ORD-1002", customerId: "demo-cust-02", customer: "DEMO · Alder Street Market", status: "Completed", channel: "Retail", total: 1940.00, date: "2026-08-19", items: 12, isDemo: true },
  { orderId: "DEMO-ORD-1001", customerId: "demo-cust-03", customer: "DEMO · Field & Foundry Supply", status: "Completed", channel: "Online", total: 1750.00, date: "2026-07-14", items: 8, isDemo: true },
];

export const DEMO_PURCHASE_ORDERS: DemoPurchaseOrderRecord[] = [
  { id: "po-01", poNumber: "DEMO-PO-2026-01", supplierId: "sup-01", supplierName: "DEMO · Northstar Electronics Co.", sku: "DEMO-ELC-003", productName: "Portable Bluetooth Party Speaker", quantity: 25, unitCost: 71.00, totalCost: 1775.00, status: "Ordered", createdAt: "2026-12-01", isDemo: true },
  { id: "po-02", poNumber: "DEMO-PO-2026-02", supplierId: "sup-02", supplierName: "DEMO · Meridian Computing Supply", sku: "DEMO-CMP-006", productName: "1TB Portable NVMe SSD", quantity: 30, unitCost: 68.00, totalCost: 2040.00, status: "Ordered", createdAt: "2026-12-02", isDemo: true },
  { id: "po-03", poNumber: "DEMO-PO-2026-03", supplierId: "sup-06", supplierName: "DEMO · Pacific Harvest Foods", sku: "DEMO-FNB-002", productName: "Barista Oat Beverage 12-Pack", quantity: 40, unitCost: 19.80, totalCost: 792.00, status: "Draft", createdAt: "2026-12-03", isDemo: true },
  { id: "po-04", poNumber: "DEMO-PO-2026-04", supplierId: "sup-03", supplierName: "DEMO · Apex Mobility Wholesale", sku: "DEMO-MOB-007", productName: "Aramid Fiber MagCase", quantity: 60, unitCost: 11.50, totalCost: 690.00, status: "Draft", createdAt: "2026-12-03", isDemo: true },
  { id: "po-05", poNumber: "DEMO-PO-2026-05", supplierId: "sup-11", supplierName: "DEMO · Metro Office & Stationery", sku: "DEMO-OFS-007", productName: "Hanging File Folders 50-Pack", quantity: 50, unitCost: 10.50, totalCost: 525.00, status: "Ordered", createdAt: "2026-12-04", isDemo: true },
  { id: "po-06", poNumber: "DEMO-PO-2026-06", supplierId: "sup-07", supplierName: "DEMO · Hearth & Home Goods", sku: "DEMO-HMK-003", productName: "Precision Espresso Coffee Grinder", quantity: 15, unitCost: 74.00, totalCost: 1110.00, status: "Received", createdAt: "2026-11-26", isDemo: true },
];

export const DEMO_INVOICES: DemoInvoiceRecord[] = [
  { id: "inv-14", invoiceNumber: "DEMO-INV-2014", orderId: "DEMO-ORD-1016", customer: "DEMO · Horizon Tech Resellers", status: "Paid", amount: 2697.00, date: "2026-12-03", dueDate: "2026-12-18", isDemo: true },
  { id: "inv-13", invoiceNumber: "DEMO-INV-2013", orderId: "DEMO-ORD-1015", customer: "DEMO · Greenway Grocers", status: "Paid", amount: 1485.50, date: "2026-12-02", dueDate: "2026-12-17", isDemo: true },
  { id: "inv-12", invoiceNumber: "DEMO-INV-2012", orderId: "DEMO-ORD-1014", customer: "DEMO · Alder Street Market", status: "Pending", amount: 964.00, date: "2026-12-01", dueDate: "2026-12-15", isDemo: true },
  { id: "inv-11", invoiceNumber: "DEMO-INV-2011", orderId: "DEMO-ORD-1013", customer: "DEMO · Ironworks Logistics", status: "Paid", amount: 3180.00, date: "2026-11-30", dueDate: "2026-12-14", isDemo: true },
  { id: "inv-10", invoiceNumber: "DEMO-INV-2010", orderId: "DEMO-ORD-1012", customer: "DEMO · BlueRidge Outfitters", status: "Pending", amount: 840.00, date: "2026-11-29", dueDate: "2026-12-14", isDemo: true },
  { id: "inv-09", invoiceNumber: "DEMO-INV-2009", orderId: "DEMO-ORD-1011", customer: "DEMO · Field & Foundry Supply", status: "Paid", amount: 2140.25, date: "2026-11-28", dueDate: "2026-12-12", isDemo: true },
  { id: "inv-08", invoiceNumber: "DEMO-INV-2008", orderId: "DEMO-ORD-1009", customer: "DEMO · Cascade Office Hub", status: "Paid", amount: 1795.00, date: "2026-11-25", dueDate: "2026-12-09", isDemo: true },
  { id: "inv-07", invoiceNumber: "DEMO-INV-2007", orderId: "DEMO-ORD-1008", customer: "DEMO · Summit Fitness Collective", status: "Paid", amount: 1320.40, date: "2026-11-21", dueDate: "2026-12-05", isDemo: true },
  { id: "inv-06", invoiceNumber: "DEMO-INV-2006", orderId: "DEMO-ORD-1007", customer: "DEMO · Harborview Pharmacy & Care", status: "Overdue", amount: 1120.80, date: "2026-11-10", dueDate: "2026-11-25", isDemo: true },
  { id: "inv-05", invoiceNumber: "DEMO-INV-2005", orderId: "DEMO-ORD-1006", customer: "DEMO · Beacon Home Studio", status: "Paid", amount: 1640.00, date: "2026-10-24", dueDate: "2026-11-08", isDemo: true },
  { id: "inv-04", invoiceNumber: "DEMO-INV-2004", orderId: "DEMO-ORD-1005", customer: "DEMO · Metro Auto Care", status: "Paid", amount: 1290.75, date: "2026-10-16", dueDate: "2026-10-31", isDemo: true },
  { id: "inv-03", invoiceNumber: "DEMO-INV-2003", orderId: "DEMO-ORD-1004", customer: "DEMO · Greenway Grocers", status: "Paid", amount: 2210.00, date: "2026-09-22", dueDate: "2026-10-07", isDemo: true },
  { id: "inv-02", invoiceNumber: "DEMO-INV-2002", orderId: "DEMO-ORD-1003", customer: "DEMO · Ironworks Logistics", status: "Paid", amount: 2890.00, date: "2026-09-09", dueDate: "2026-09-24", isDemo: true },
  { id: "inv-01", invoiceNumber: "DEMO-INV-2001", orderId: "DEMO-ORD-1002", customer: "DEMO · Alder Street Market", status: "Overdue", amount: 1940.00, date: "2026-08-19", dueDate: "2026-09-03", isDemo: true },
];
