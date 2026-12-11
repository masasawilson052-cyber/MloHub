import zlib from 'node:zlib';

export interface DemoDishSpec {
  id: string;
  nameEn: string;
  nameSw: string;
  descEn: string;
  descSw: string;
  priceTzs: number;
  rgb: [number, number, number];
}

export interface DemoRestaurantSpec {
  id: string;
  slug: string;
  name: string;
  cuisine: string;
  area: string;
  district: string;
  ward: string;
  address: string;
  phone: string;
  lat: number;
  lng: number;
  launchedDaysAgo: number; // <= 30 => 'Mpya' badge
  lowHealth?: boolean;
  deliveryZones: { name: string; wards: string[]; feeTzs: number; minOrderTzs: number }[];
  dishes: DemoDishSpec[];
}

export const DEMO_RESTAURANTS: DemoRestaurantSpec[] = [
  {
    id: 'demo_rest_sinza',
    slug: 'mama-amina-lishe-sinza',
    name: 'Mama Amina Lishe',
    cuisine: 'Mama Lishe • Swahili Home Food',
    area: 'Sinza',
    district: 'Ubungo',
    ward: 'Sinza',
    address: 'Sinza Palestina, Dar es Salaam',
    phone: '+255755101001',
    lat: -6.7824,
    lng: 39.2248,
    launchedDaysAgo: 75,
    deliveryZones: [
      { name: 'Sinza & Kijitonyama', wards: ['Sinza', 'Kijitonyama'], feeTzs: 2000, minOrderTzs: 5000 },
      { name: 'Mwenge & Shekilango', wards: ['Mwenge', 'Ubungo'], feeTzs: 3000, minOrderTzs: 8000 },
    ],
    dishes: [
      { id: 'demo_item_sinza_1', nameEn: 'Rice & Coconut Beans', nameSw: 'Wali Maharage ya Nazi', descEn: 'Steamed rice with creamy coconut red beans', descSw: 'Wali mweupe na maharage ya nazi safi', priceTzs: 3500, rgb: [217, 119, 6] },
      { id: 'demo_item_sinza_2', nameEn: 'Ugali & Beef Stew', nameSw: 'Ugali Nyama Mchuzi', descEn: 'Fresh stiff maize porridge with tender beef stew & greens', descSw: 'Ugali laini na mchuzi wa nyama na mchicha', priceTzs: 5500, rgb: [180, 83, 9] },
      { id: 'demo_item_sinza_3', nameEn: 'Chicken Pilau', nameSw: 'Pilau Kuku', descEn: 'Spiced Dar es Salaam pilau with local chicken & kachumbari', descSw: 'Pilau yenye viungo na kuku wa kienyeji na kachumbari', priceTzs: 7000, rgb: [194, 65, 12] },
      { id: 'demo_item_sinza_4', nameEn: 'Spiced Tea & Maandazi (3pc)', nameSw: 'Chai ya Tangawizi na Maandazi', descEn: 'Hot ginger milk tea with 3 fluffy coastal donuts', descSw: 'Chai ya maziwa na tangawizi pamoja na maandazi matatu', priceTzs: 2500, rgb: [146, 64, 14] },
    ],
  },
  {
    id: 'demo_rest_mikocheni',
    slug: 'chipsi-mayai-corner-mikocheni',
    name: 'Chipsi Mayai Corner Mikocheni',
    cuisine: 'Street Grills • Chipsi Mayai',
    area: 'Mikocheni',
    district: 'Kinondoni',
    ward: 'Mikocheni',
    address: 'Mikocheni B, Old Bagamoyo Rd, Dar es Salaam',
    phone: '+255755101002',
    lat: -6.7652,
    lng: 39.2546,
    launchedDaysAgo: 65,
    deliveryZones: [
      { name: 'Mikocheni A & B', wards: ['Mikocheni', 'Regent Estate'], feeTzs: 2000, minOrderTzs: 5000 },
      { name: 'Msasani & Mwenge', wards: ['Msasani', 'Mwenge'], feeTzs: 3000, minOrderTzs: 7000 },
    ],
    dishes: [
      { id: 'demo_item_miko_1', nameEn: 'Classic Chipsi Mayai', nameSw: 'Chipsi Mayai (Zege)', descEn: 'Golden potato fries omelette with kachumbari & pilipili', descSw: 'Zege moto moto na kachumbari na pilipili ya embe', priceTzs: 4500, rgb: [234, 179, 8] },
      { id: 'demo_item_miko_2', nameEn: 'Chipsi Kuku (Quarter)', nameSw: 'Chipsi Kuku Robo', descEn: 'Crispy chips with charcoal-grilled quarter chicken', descSw: 'Chipsi kavu na kuku robo wa kuchoma', priceTzs: 8500, rgb: [202, 138, 4] },
      { id: 'demo_item_miko_3', nameEn: 'Beef Mishkaki (5 Skewers)', nameSw: 'Mishkaki ya Nyama (5)', descEn: 'Marinated charcoal beef skewers with lime', descSw: 'Mishkaki mitano ya nyama laini na limao', priceTzs: 5000, rgb: [153, 27, 27] },
      { id: 'demo_item_miko_4', nameEn: 'Chilled Tamarind Juice', nameSw: 'Juisi ya Ukwaju Baridi', descEn: 'Refreshing house-made chilled tamarind juice', descSw: 'Juisi tamu ya ukwaju wa asili baridi', priceTzs: 2000, rgb: [120, 53, 15] },
    ],
  },
  {
    id: 'demo_rest_kariakoo',
    slug: 'kariakoo-pilau-house',
    name: 'Kariakoo Pilau House',
    cuisine: 'Pilau & Biryani',
    area: 'Kariakoo',
    district: 'Ilala',
    ward: 'Kariakoo',
    address: 'Msimbazi St, Kariakoo, Dar es Salaam',
    phone: '+255755101003',
    lat: -6.8195,
    lng: 39.2725,
    launchedDaysAgo: 90,
    lowHealth: true,
    deliveryZones: [
      { name: 'Kariakoo & Ilala', wards: ['Kariakoo', 'Ilala', 'Jangwani'], feeTzs: 2000, minOrderTzs: 5000 },
      { name: 'Upanga & Posta', wards: ['Upanga', 'Kivukoni'], feeTzs: 3000, minOrderTzs: 8000 },
    ],
    dishes: [
      { id: 'demo_item_kkoo_1', nameEn: 'Beef Pilau Special', nameSw: 'Pilau Nyama Maalum', descEn: 'Aromatic whole-spice beef pilau with banana & salad', descSw: 'Pilau ya nyama yenye hiliki na mdalasini na ndizi mbivu', priceTzs: 6500, rgb: [185, 28, 28] },
      { id: 'demo_item_kkoo_2', nameEn: 'Friday Chicken Biryani', nameSw: 'Biryani ya Kuku', descEn: 'Layered saffron rice with rich masala chicken curry', descSw: 'Biryani nzito ya kuku wa masala na raita', priceTzs: 9500, rgb: [220, 38, 38] },
      { id: 'demo_item_kkoo_3', nameEn: 'Goat Pilau Platter', nameSw: 'Pilau Mbuzi', descEn: 'Slow-braised goat meat folded into fragrant rice', descSw: 'Pilau ya nyama ya mbuzi laini', priceTzs: 8500, rgb: [154, 52, 18] },
      { id: 'demo_item_kkoo_4', nameEn: 'Fresh Mango Juice', nameSw: 'Juisi ya Embe Halisi', descEn: '100% pressed coastal mango juice', descSw: 'Juisi halisi ya embe bila sukari ya ziada', priceTzs: 2500, rgb: [245, 158, 11] },
    ],
  },
  {
    id: 'demo_rest_masaki',
    slug: 'kahawa-and-co-masaki',
    name: 'Kahawa & Co. Masaki',
    cuisine: 'Cafe • Coffee & Brunch',
    area: 'Masaki',
    district: 'Kinondoni',
    ward: 'Msasani',
    address: 'Haile Selassie Rd, Masaki, Dar es Salaam',
    phone: '+255755101004',
    lat: -6.7523,
    lng: 39.2799,
    launchedDaysAgo: 80,
    deliveryZones: [
      { name: 'Masaki & Oysterbay', wards: ['Msasani', 'Masaki', 'Oysterbay'], feeTzs: 2500, minOrderTzs: 8000 },
      { name: 'Ada Estate & Kinondoni', wards: ['Kinondoni', 'Mikocheni'], feeTzs: 3500, minOrderTzs: 10000 },
    ],
    dishes: [
      { id: 'demo_item_masa_1', nameEn: 'Kilimanjaro Iced Latte', nameSw: 'Kahawa Baridi ya Maziwa', descEn: 'Single-origin Moshi arabica espresso over cold milk', descSw: 'Kahawa halisi ya Kilimanjaro na maziwa baridi', priceTzs: 7500, rgb: [120, 53, 15] },
      { id: 'demo_item_masa_2', nameEn: 'Chapati Avocado Rolex', nameSw: 'Chapati Mayai na Parachichi', descEn: 'Flaky chapati rolled with herbed omelette & avocado', descSw: 'Chapati laini yenye mayai na parachichi', priceTzs: 6500, rgb: [22, 163, 74] },
      { id: 'demo_item_masa_3', nameEn: 'Chicken Club Sandwich', nameSw: 'Sandwich ya Kuku', descEn: 'Toasted sourdough with grilled chicken & house slaw', descSw: 'Mkate wa kuchoma na kuku na mbogamboga', priceTzs: 11000, rgb: [202, 138, 4] },
      { id: 'demo_item_masa_4', nameEn: 'Passion & Mint Cooler', nameSw: 'Juisi ya Pasheni na Nanaa', descEn: 'Fresh passion fruit blended with garden mint', descSw: 'Juisi baridi ya pasheni na majani ya nanaa', priceTzs: 5000, rgb: [234, 88, 12] },
    ],
  },
  {
    id: 'demo_rest_mwenge',
    slug: 'mwenge-nyama-choma-grill',
    name: 'Mwenge Nyama Choma Grill',
    cuisine: 'Nyama Choma • BBQ Grill',
    area: 'Mwenge',
    district: 'Kinondoni',
    ward: 'Mwenge',
    address: 'Sam Nujoma Rd, Mwenge, Dar es Salaam',
    phone: '+255755101005',
    lat: -6.7709,
    lng: 39.2286,
    launchedDaysAgo: 70,
    deliveryZones: [
      { name: 'Mwenge & Sinza', wards: ['Mwenge', 'Sinza', 'Makongo'], feeTzs: 2500, minOrderTzs: 8000 },
      { name: 'Mlimani & Mikocheni', wards: ['Ubungo', 'Mikocheni'], feeTzs: 3000, minOrderTzs: 10000 },
    ],
    dishes: [
      { id: 'demo_item_mwen_1', nameEn: 'Charcoal Goat Roast (1/2 kg)', nameSw: 'Mbuzi Choma Nusu Kilo', descEn: 'Slow-grilled tender goat ribs with sea salt & kachumbari', descSw: 'Mbuzi choma nusu kilo na kachumbari safi', priceTzs: 16000, rgb: [127, 29, 29] },
      { id: 'demo_item_mwen_2', nameEn: 'Half Grilled Local Chicken', nameSw: 'Kuku Choma Nusu', descEn: 'Smoky charcoal chicken glazed with lemon & garlic', descSw: 'Kuku wa kuchoma nusu na limao na kitunguu saumu', priceTzs: 12000, rgb: [180, 83, 9] },
      { id: 'demo_item_mwen_3', nameEn: 'Roasted Plantains (Ndizi)', nameSw: 'Ndizi Choma (4)', descEn: 'Sweet Bukoba plantains roasted over glowing embers', descSw: 'Ndizi nne za kuchoma kwenye mkaa', priceTzs: 4000, rgb: [217, 119, 6] },
      { id: 'demo_item_mwen_4', nameEn: 'Large Ugali & Greens', nameSw: 'Ugali Mkubwa na Mchicha', descEn: 'Hearty ugali portion paired with sautéed amaranth', descSw: 'Ugali mkubwa wa kushiba na mboga za majani', priceTzs: 3000, rgb: [21, 128, 61] },
    ],
  },
  {
    id: 'demo_rest_ubungo',
    slug: 'chuo-bakery-and-bites-ubungo',
    name: 'Chuo Bakery & Bites',
    cuisine: 'Bakery • Pastries & Tea',
    area: 'Ubungo / UDSM',
    district: 'Ubungo',
    ward: 'Ubungo',
    address: 'University Rd, near UDSM Main Gate, Dar es Salaam',
    phone: '+255755101006',
    lat: -6.7812,
    lng: 39.2055,
    launchedDaysAgo: 10, // MPYA (< 30 days)
    deliveryZones: [
      { name: 'UDSM & Ubungo', wards: ['Ubungo', 'Survey', 'Makongo'], feeTzs: 1500, minOrderTzs: 4000 },
      { name: 'Sinza & Kimara', wards: ['Sinza', 'Kimara'], feeTzs: 2500, minOrderTzs: 6000 },
    ],
    dishes: [
      { id: 'demo_item_ubun_1', nameEn: 'Crispy Beef Samosas (4pc)', nameSw: 'Sambusa za Nyama (4)', descEn: 'Hand-folded spiced minced beef samosas baked fresh', descSw: 'Sambusa nne moto za nyama ya kusaga', priceTzs: 4000, rgb: [217, 119, 6] },
      { id: 'demo_item_ubun_2', nameEn: 'Coconut Rice Cakes (5pc)', nameSw: 'Vitumbua vya Nazi (5)', descEn: 'Cardamom-scented coastal rice pancakes', descSw: 'Vitumbua vitano laini vyenye hiliki na nazi', priceTzs: 2500, rgb: [245, 158, 11] },
      { id: 'demo_item_ubun_3', nameEn: 'Swahili Rice Bread', nameSw: 'Mkate wa Kumimina', descEn: 'Baked coconut rice sponge cake slice', descSw: 'Mkate mtamu wa kumimina uliookwa leo', priceTzs: 6000, rgb: [180, 83, 9] },
      { id: 'demo_item_ubun_4', nameEn: 'Vanilla Celebration Slice', nameSw: 'Keki ya Vanila', descEn: 'Soft buttercream vanilla sponge slice', descSw: 'Keki laini ya vanila', priceTzs: 5000, rgb: [236, 72, 153] },
    ],
  },
  {
    id: 'demo_rest_kinondoni',
    slug: 'bahari-seafood-kinondoni',
    name: 'Bahari Seafood Kinondoni',
    cuisine: 'Seafood • Coastal Swahili',
    area: 'Kinondoni',
    district: 'Kinondoni',
    ward: 'Kinondoni',
    address: 'Kawawa Rd, Kinondoni Studio, Dar es Salaam',
    phone: '+255755101007',
    lat: -6.7896,
    lng: 39.2662,
    launchedDaysAgo: 18, // MPYA (< 30 days)
    deliveryZones: [
      { name: 'Kinondoni & Mwananyamala', wards: ['Kinondoni', 'Mwananyamala'], feeTzs: 2000, minOrderTzs: 6000 },
      { name: 'Magomeni & Upanga', wards: ['Magomeni', 'Upanga'], feeTzs: 3000, minOrderTzs: 10000 },
    ],
    dishes: [
      { id: 'demo_item_kino_1', nameEn: 'Coconut Grilled Red Snapper', nameSw: 'Samaki wa Kupaka', descEn: 'Whole Indian Ocean fish basted in spiced coconut tamarind sauce', descSw: 'Samaki mzima wa kuchoma na mchuzi mzito wa nazi', priceTzs: 15000, rgb: [14, 116, 144] },
      { id: 'demo_item_kino_2', nameEn: 'Coconut Octopus Curry', nameSw: 'Pweza wa Nazi', descEn: 'Tender coastal octopus simmered in fresh coconut curry', descSw: 'Pweza laini aliyepikwa kwa nazi na viungo vya pwani', priceTzs: 13500, rgb: [3, 105, 161] },
      { id: 'demo_item_kino_3', nameEn: 'Fragrant Coconut Rice', nameSw: 'Wali wa Nazi', descEn: 'Fluffy basmati rice cooked in fresh coconut cream', descSw: 'Wali wa nazi wenye harufu nzuri', priceTzs: 4500, rgb: [71, 85, 105] },
      { id: 'demo_item_kino_4', nameEn: 'Calamari & Chips', nameSw: 'Ngisi wa Kukaanga na Chipsi', descEn: 'Crispy fried squid rings with garlic lime dip', descSw: 'Ngisi wa kukaanga na chipsi na sosi ya limao', priceTzs: 12000, rgb: [2, 132, 199] },
    ],
  },
  {
    id: 'demo_rest_mbezi',
    slug: 'mbezi-fast-bites',
    name: 'Mbezi Fast Bites',
    cuisine: 'Fast Food • Burgers & Shawarma',
    area: 'Mbezi',
    district: 'Kinondoni',
    ward: 'Mbezi Beach',
    address: 'Bagamoyo Rd, Mbezi Beach Africana, Dar es Salaam',
    phone: '+255755101008',
    lat: -6.7124,
    lng: 39.2221,
    launchedDaysAgo: 55,
    deliveryZones: [
      { name: 'Mbezi Beach & Kawe', wards: ['Mbezi Beach', 'Kawe'], feeTzs: 2500, minOrderTzs: 6000 },
      { name: 'Tegeta & Kunduchi', wards: ['Tegeta', 'Kunduchi'], feeTzs: 3500, minOrderTzs: 10000 },
    ],
    dishes: [
      { id: 'demo_item_mbez_1', nameEn: 'Spiced Chicken Shawarma', nameSw: 'Shawarma ya Kuku', descEn: 'Warm flatbread wrap loaded with garlic chicken & pickles', descSw: 'Shawarma moto ya kuku na sosi ya kitunguu saumu', priceTzs: 7000, rgb: [234, 88, 12] },
      { id: 'demo_item_mbez_2', nameEn: 'Double Beef Burger & Fries', nameSw: 'Baga ya Nyama na Chipsi', descEn: 'Flame-grilled beef patty, melted cheese & crisp fries', descSw: 'Baga kubwa ya nyama, jibini na chipsi kavu', priceTzs: 11500, rgb: [194, 65, 12] },
      { id: 'demo_item_mbez_3', nameEn: 'Crispy Chicken Box (3pc)', nameSw: 'Kuku wa Kukaanga (Vipande 3)', descEn: '3 pieces crunchy spiced fried chicken + regular fries', descSw: 'Vipande vitatu vya kuku wa kukaanga na chipsi', priceTzs: 10000, rgb: [217, 119, 6] },
      { id: 'demo_item_mbez_4', nameEn: 'Tropical Mango Smoothie', nameSw: 'Smuthii ya Embe', descEn: 'Thick chilled mango & yogurt smoothie', descSw: 'Kinywaji kizito baridi cha embe na mtindi', priceTzs: 4500, rgb: [245, 158, 11] },
    ],
  },
];

/**
 * Generates an original, cleanly licensed (MloHub-owned) 240x160 PNG dish card
 * using Node's built-in zlib so staging dish photos live in the staging Storage
 * bucket with zero scraped third-party images.
 */
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export function generateOriginalDishPng(rgb: [number, number, number]): Buffer {
  const width = 240;
  const height = 160;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  const cx = width / 2;
  const cy = height / 2;
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 3 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const isPlate = dist < 54;
      const isRim = dist >= 54 && dist < 60;
      const shade = 0.78 + 0.22 * (1 - y / height);
      let r = Math.min(255, Math.round(rgb[0] * shade));
      let g = Math.min(255, Math.round(rgb[1] * shade));
      let b = Math.min(255, Math.round(rgb[2] * shade));
      if (isRim) {
        r = 250; g = 245; b = 235;
      } else if (isPlate) {
        r = Math.min(255, Math.round(rgb[0] * 0.55 + 115));
        g = Math.min(255, Math.round(rgb[1] * 0.55 + 100));
        b = Math.min(255, Math.round(rgb[2] * 0.55 + 85));
      }
      const p = rowStart + 1 + x * 3;
      raw[p] = r;
      raw[p + 1] = g;
      raw[p + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}
