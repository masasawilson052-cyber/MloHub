export type StarterTemplateGroup = 'MAMA_LISHE' | 'RESTAURANT' | 'CAFE' | 'FAST_FOOD' | 'BAKERY';

export interface StarterDishTemplate {
  id: string;
  group: StarterTemplateGroup;
  nameEn: string;
  nameSw: string;
  descriptionEn: string;
  descriptionSw: string;
  category: string;
  // Intentionally NO priceTzs — owner MUST type every price
}

export const STARTER_TEMPLATE_GROUPS: { id: StarterTemplateGroup; labelEn: string; labelSw: string }[] = [
  { id: 'MAMA_LISHE', labelEn: 'Mama Lishe', labelSw: 'Mama Lishe' },
  { id: 'RESTAURANT', labelEn: 'Restaurant', labelSw: 'Mgahawa' },
  { id: 'FAST_FOOD', labelEn: 'Fast Food', labelSw: 'Chakula cha Haraka' },
  { id: 'CAFE', labelEn: 'Cafe & Breakfast', labelSw: 'Kifungua Kinywa / Kahawa' },
  { id: 'BAKERY', labelEn: 'Bakery', labelSw: 'Beki / Vitafunwa' },
];

export const TANZANIAN_STARTER_DISHES: StarterDishTemplate[] = [
  // Mama Lishe
  {
    id: 'tpl_wali_maharage',
    group: 'MAMA_LISHE',
    nameEn: 'Rice & Coconut Beans',
    nameSw: 'Wali Maharage',
    descriptionEn: 'Steamed white rice served with creamy Tanzanian coconut beans and greens.',
    descriptionSw: 'Wali mweupe mtamu pamoja na maharage ya nazi na mboga za majani.',
    category: 'Main Dishes',
  },
  {
    id: 'tpl_wali_nyama',
    group: 'MAMA_LISHE',
    nameEn: 'Rice & Beef Stew',
    nameSw: 'Wali Nyama',
    descriptionEn: 'Fluffy steamed rice paired with slow-cooked spiced beef stew.',
    descriptionSw: 'Wali laini ukisindikizwa na rosti ya nyama ya ngombe iliyoiva vizuri.',
    category: 'Main Dishes',
  },
  {
    id: 'tpl_ugali_nyama',
    group: 'MAMA_LISHE',
    nameEn: 'Ugali & Beef Stew',
    nameSw: 'Ugali Nyama',
    descriptionEn: 'Hot stiff maize meal served with tender beef stew and leafy greens.',
    descriptionSw: 'Ugali wa moto pamoja na nyama ya rosti na mboga za majani.',
    category: 'Main Dishes',
  },
  {
    id: 'tpl_ugali_dagaa',
    group: 'MAMA_LISHE',
    nameEn: 'Ugali & Fried Sardines',
    nameSw: 'Ugali Dagaa',
    descriptionEn: 'Traditional ugali served with crispy spiced Lake Victoria dagaa.',
    descriptionSw: 'Ugali wa moto pamoja na dagaa waliokaangwa vizuri kwa viungo.',
    category: 'Main Dishes',
  },
  {
    id: 'tpl_ndizi_nyama',
    group: 'MAMA_LISHE',
    nameEn: 'Plantain & Beef Stew',
    nameSw: 'Ndizi Nyama',
    descriptionEn: 'Soft green bananas simmered in rich beef broth with light spices.',
    descriptionSw: 'Ndizi za kupika zilizopikwa kwa mchuzi mzito wa nyama ya ngombe.',
    category: 'Main Dishes',
  },
  {
    id: 'tpl_makande',
    group: 'MAMA_LISHE',
    nameEn: 'Makande (Maize & Beans)',
    nameSw: 'Makande',
    descriptionEn: 'Hearty slow-simmered maize and beans cooked with coconut milk.',
    descriptionSw: 'Makande matamu ya mahindi na maharage yaliyopikwa kwa tui la nazi.',
    category: 'Main Dishes',
  },

  // Restaurant
  {
    id: 'tpl_pilau_nyama',
    group: 'RESTAURANT',
    nameEn: 'Beef Pilau',
    nameSw: 'Pilau Nyama',
    descriptionEn: 'Fragrant coastal spiced rice cooked with tender beef and served with kachumbari.',
    descriptionSw: 'Pilau yenye harufu nzuri ya viungo vya pwani na nyama laini pamoja na kachumbari.',
    category: 'Main Dishes',
  },
  {
    id: 'tpl_biryani_kuku',
    group: 'RESTAURANT',
    nameEn: 'Chicken Biryani',
    nameSw: 'Biryani ya Kuku',
    descriptionEn: 'Layered aromatic basmati rice with spiced masala chicken and fresh salad.',
    descriptionSw: 'Biryani tamu ya kuku yenye viungo kamili na kachumbari mpya.',
    category: 'Main Dishes',
  },
  {
    id: 'tpl_kuku_choma',
    group: 'RESTAURANT',
    nameEn: 'Charcoal Grilled Chicken',
    nameSw: 'Kuku Choma',
    descriptionEn: 'Quarter chicken marinated in local spices and grilled over hot charcoal.',
    descriptionSw: 'Kuku wa kuchoma kwenye mkaa aliyekolezwa viungo vya asili.',
    category: 'Grill & BBQ',
  },
  {
    id: 'tpl_samaki_choma',
    group: 'RESTAURANT',
    nameEn: 'Grilled Tilapia Fish',
    nameSw: 'Samaki Choma (Sato)',
    descriptionEn: 'Whole fresh tilapia seasoned with lemon, garlic, and ginger, grilled to order.',
    descriptionSw: 'Samaki sato mzima wa kuchoma aliyeandaliwa kwa limao, kitunguu saumu na tangawizi.',
    category: 'Grill & BBQ',
  },
  {
    id: 'tpl_mchemsho',
    group: 'RESTAURANT',
    nameEn: 'Chicken Mchemsho',
    nameSw: 'Mchemsho wa Kuku',
    descriptionEn: 'Rich boiled chicken soup with plantains, potatoes, carrots, and cabbage.',
    descriptionSw: 'Mchemsho mzito wa kuku ukiwa na ndizi, viazi, karoti na kabichi.',
    category: 'Soups',
  },

  // Fast Food
  {
    id: 'tpl_chipsi_mayai',
    group: 'FAST_FOOD',
    nameEn: 'Chipsi Mayai (Fries Omelette)',
    nameSw: 'Chipsi Mayai',
    descriptionEn: 'Golden French fries folded into a fluffy pan-fried egg omelette with kachumbari.',
    descriptionSw: 'Chipsi mayai za moto zilizokaangwa vizuri pamoja na kachumbari.',
    category: 'Fast Food',
  },
  {
    id: 'tpl_chipsi_kuku',
    group: 'FAST_FOOD',
    nameEn: 'Chips & Fried Chicken',
    nameSw: 'Chipsi Kuku',
    descriptionEn: 'Crispy freshly fried chips served with tender seasoned fried chicken.',
    descriptionSw: 'Chipsi kavu za moto pamoja na kipande cha kuku aliyekaangwa.',
    category: 'Fast Food',
  },
  {
    id: 'tpl_mishkaki',
    group: 'FAST_FOOD',
    nameEn: 'Beef Mishkaki Skewers',
    nameSw: 'Mishkaki ya Ngombe',
    descriptionEn: 'Juicy marinated beef skewers flame-grilled over charcoal.',
    descriptionSw: 'Mishkaki laini ya nyama ya ngombe iliyochomwa kwenye mkaa.',
    category: 'Grill & BBQ',
  },
  {
    id: 'tpl_shawarma',
    group: 'FAST_FOOD',
    nameEn: 'Chicken Shawarma Wrap',
    nameSw: 'Shawarma ya Kuku',
    descriptionEn: 'Warm flatbread wrap filled with spiced grilled chicken, fresh veggies, and garlic sauce.',
    descriptionSw: 'Shawarma ya kuku yenye mboga mpya na sosi ya kitunguu saumu.',
    category: 'Fast Food',
  },

  // Cafe & Breakfast
  {
    id: 'tpl_chai_maandazi',
    group: 'CAFE',
    nameEn: 'Spiced Tea & Maandazi',
    nameSw: 'Chai ya Tangawizi na Maandazi',
    descriptionEn: 'Hot Tanzanian ginger milk tea served with freshly fried soft maandazi.',
    descriptionSw: 'Chai ya maziwa na tangawizi ya moto pamoja na maandazi laini.',
    category: 'Breakfast',
  },
  {
    id: 'tpl_chapati_maharage',
    group: 'CAFE',
    nameEn: 'Chapati & Beans',
    nameSw: 'Chapati na Maharage',
    descriptionEn: 'Soft flaky pan-griddled chapati served with warm spiced coconut beans.',
    descriptionSw: 'Chapati laini za kusukuma pamoja na maharage matamu ya nazi.',
    category: 'Breakfast',
  },
  {
    id: 'tpl_supu_chapati',
    group: 'CAFE',
    nameEn: 'Beef Soup & Chapati',
    nameSw: 'Supu ya Nyama na Chapati',
    descriptionEn: 'Hot morning beef soup served with fresh chapati and lime.',
    descriptionSw: 'Supu ya moto ya nyama ya ngombe pamoja na chapati na ndimu.',
    category: 'Breakfast',
  },

  // Bakery
  {
    id: 'tpl_maandazi_pack',
    group: 'BAKERY',
    nameEn: 'Coconut Maandazi (4 pcs)',
    nameSw: 'Maandazi ya Nazi (4)',
    descriptionEn: 'Light golden Swahili doughnuts infused with cardamom and coconut milk.',
    descriptionSw: 'Maandazi laini ya nazi yenye harufu nzuri ya iliki.',
    category: 'Bakery',
  },
  {
    id: 'tpl_vitumbua_pack',
    group: 'BAKERY',
    nameEn: 'Rice Vitumbua (4 pcs)',
    nameSw: 'Vitumbua (4)',
    descriptionEn: 'Soft traditional rice-flour coconut puffs baked fresh every morning.',
    descriptionSw: 'Vitumbua laini vya mchele na nazi vilivyopikwa vipya asubuhi.',
    category: 'Bakery',
  },
  {
    id: 'tpl_sambusa_pack',
    group: 'BAKERY',
    nameEn: 'Beef Samosas (3 pcs)',
    nameSw: 'Sambusa za Nyama (3)',
    descriptionEn: 'Crispy triangular pastry pockets filled with spiced minced beef.',
    descriptionSw: 'Sambusa kavu zilizojazwa nyama ya kusaga yenye viungo.',
    category: 'Bakery',
  },
];
