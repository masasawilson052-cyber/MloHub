import React from 'react';
import Head from 'expo-router/head';
import { buildRestaurantHeadMeta, RestaurantSeoInput } from '../../utils/restaurantSeo';

interface RestaurantHeadMetaProps {
  restaurant: RestaurantSeoInput;
  lang: 'en' | 'sw';
}

export const RestaurantHeadMeta: React.FC<RestaurantHeadMetaProps> = ({ restaurant, lang }) => {
  const meta = buildRestaurantHeadMeta({ restaurant, lang });
  return (
    <Head>
      <title>{meta.title}</title>
      <meta name="description" content={meta.description} />
      <link rel="canonical" href={meta.canonicalUrl} />
      <link rel="alternate" hrefLang="en" href={meta.alternateEnUrl} />
      <link rel="alternate" hrefLang="sw" href={meta.alternateSwUrl} />
      <link rel="alternate" hrefLang="x-default" href={meta.canonicalUrl} />
      <meta property="og:type" content="restaurant.restaurant" />
      <meta property="og:title" content={meta.title} />
      <meta property="og:description" content={meta.description} />
      <meta property="og:image" content={meta.ogImage} />
      <meta property="og:url" content={meta.canonicalUrl} />
      <script type="application/ld+json">{JSON.stringify(meta.jsonLd)}</script>
    </Head>
  );
};
