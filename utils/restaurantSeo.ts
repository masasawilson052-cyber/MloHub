export function buildWhatsAppShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export interface RestaurantSeoInput {
  id: string;
  name: string;
  cuisine?: string | null;
  area?: string | null;
  address?: string | null;
  coverImage?: string | null;
  priceRange?: string | null;
  openingHours?: string | null;
}

export function buildRestaurantHeadMeta(params: {
  restaurant: RestaurantSeoInput;
  lang: 'en' | 'sw';
  baseUrl?: string;
}) {
  const { restaurant, lang } = params;
  const baseUrl = (params.baseUrl || process.env.EXPO_PUBLIC_APP_URL || 'https://mlohub.co.tz').replace(/\/+$/, '');
  const canonicalUrl = `${baseUrl}/restaurant/${restaurant.id}`;
  const alternateEnUrl = `${canonicalUrl}?lang=en`;
  const alternateSwUrl = `${canonicalUrl}?lang=sw`;
  const ogImage =
    restaurant.coverImage ||
    `${baseUrl}/icons/icon-512.png`;

  const title =
    lang === 'sw'
      ? `${restaurant.name} — Agiza Chakula | MloHub`
      : `${restaurant.name} — Order Food | MloHub`;

  const description =
    lang === 'sw'
      ? `Agiza chakula kutoka ${restaurant.name}${restaurant.area ? ` (${restaurant.area})` : ''} kupitia MloHub.`
      : `Order fresh food from ${restaurant.name}${restaurant.area ? ` in ${restaurant.area}` : ''} on MloHub.`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    name: restaurant.name,
    url: canonicalUrl,
    image: ogImage,
    servesCuisine: restaurant.cuisine || 'Tanzanian',
    priceRange: restaurant.priceRange || 'TZS 5,000 - 30,000',
    openingHours: restaurant.openingHours || 'Mo-Su 08:00-22:00',
    address: {
      '@type': 'PostalAddress',
      streetAddress: restaurant.address || restaurant.area || 'Dar es Salaam',
      addressLocality: restaurant.area || 'Dar es Salaam',
      addressCountry: 'TZ',
    },
  };

  return {
    title,
    description,
    canonicalUrl,
    alternateEnUrl,
    alternateSwUrl,
    ogImage,
    jsonLd,
  };
}
