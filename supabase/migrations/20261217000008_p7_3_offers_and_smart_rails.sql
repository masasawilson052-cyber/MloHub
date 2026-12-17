-- ============================================================================
-- P7-3: Customer offers RPC, smart home rails (Order again, Right now,
-- Under TZS 5,000, Offers near you), PRICE_LOW / TOP_RATED(5+) / has_offer,
-- and capped offer boost (+8, excluded for AT_RISK/REVIEW).
-- ============================================================================

CREATE OR REPLACE FUNCTION public._is_promotion_eligible_for_user(
    p_promo   public.promotions,
    p_user_id UUID,
    p_now     TIMESTAMPTZ DEFAULT clock_timestamp()
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_clock TIME := (p_now AT TIME ZONE 'Africa/Dar_es_Salaam')::TIME;
    v_verified BOOLEAN := FALSE;
    v_phone TEXT := NULL;
    v_last_phone TEXT := NULL;
    v_prior_any INTEGER := 0;
    v_prior_rest INTEGER := 0;
    v_prior_60d INTEGER := 0;
    v_used_cnt INTEGER := 0;
BEGIN
    IF p_promo.status <> 'ACTIVE' OR p_promo.starts_at > p_now OR p_promo.ends_at <= p_now THEN
        RETURN FALSE;
    END IF;

    IF p_promo.budget_tzs IS NOT NULL AND p_promo.spent_tzs >= p_promo.budget_tzs THEN
        RETURN FALSE;
    END IF;

    IF p_promo.daypart_start IS NOT NULL AND p_promo.daypart_end IS NOT NULL THEN
        IF p_promo.daypart_start <= p_promo.daypart_end THEN
            IF v_clock < p_promo.daypart_start OR v_clock > p_promo.daypart_end THEN
                RETURN FALSE;
            END IF;
        ELSE
            IF v_clock < p_promo.daypart_start AND v_clock > p_promo.daypart_end THEN
                RETURN FALSE;
            END IF;
        END IF;
    END IF;

    IF p_user_id IS NULL THEN
        RETURN (p_promo.audience = 'ALL' AND p_promo.kind <> 'FIRST_ORDER_AT_RESTAURANT');
    END IF;

    SELECT
        COALESCE(is_phone_verified, FALSE),
        NULLIF(trim(COALESCE(phone, '')), ''),
        NULLIF(trim(COALESCE(last_payment_phone, '')), '')
    INTO v_verified, v_phone, v_last_phone
    FROM public.profiles
    WHERE id = p_user_id;

    IF (p_promo.audience = 'NEW_TO_PLATFORM' OR p_promo.kind = 'PLATFORM_VOUCHER') AND NOT COALESCE(v_verified, FALSE) THEN
        RETURN FALSE;
    END IF;

    SELECT
        COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum),
        COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum AND restaurant_id = p_promo.restaurant_id),
        COUNT(*) FILTER (WHERE status <> 'CANCELLED'::public.order_status_enum AND created_at >= p_now - INTERVAL '60 days')
    INTO v_prior_any, v_prior_rest, v_prior_60d
    FROM public.orders
    WHERE user_id = p_user_id;

    IF p_promo.audience = 'NEW_TO_PLATFORM' AND v_prior_any > 0 THEN
        RETURN FALSE;
    END IF;
    IF (p_promo.audience = 'NEW_TO_RESTAURANT' OR p_promo.kind = 'FIRST_ORDER_AT_RESTAURANT') AND v_prior_rest > 0 THEN
        RETURN FALSE;
    END IF;
    IF p_promo.audience = 'LAPSED_60D' AND (v_prior_any = 0 OR v_prior_60d > 0) THEN
        RETURN FALSE;
    END IF;

    SELECT COUNT(*)::INTEGER INTO v_used_cnt
    FROM public.promotion_redemptions pr
    LEFT JOIN public.profiles up ON up.id = pr.user_id
    WHERE pr.promotion_id = p_promo.id
      AND pr.status = 'APPLIED'
      AND (
          pr.user_id = p_user_id
          OR (v_phone IS NOT NULL AND (pr.payer_phone = v_phone OR up.phone = v_phone OR up.last_payment_phone = v_phone))
          OR (v_last_phone IS NOT NULL AND (pr.payer_phone = v_last_phone OR up.phone = v_last_phone OR up.last_payment_phone = v_last_phone))
      );

    IF v_used_cnt >= p_promo.per_customer_limit THEN
        RETURN FALSE;
    END IF;

    RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public._is_promotion_eligible_for_user(public.promotions, UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._is_promotion_eligible_for_user(public.promotions, UUID, TIMESTAMPTZ) TO service_role;

CREATE OR REPLACE FUNCTION public.get_active_offers_for_branches(
    p_branch_ids UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_user_id UUID := auth.uid();
    v_enabled BOOLEAN := TRUE;
    v_res JSONB := '[]'::jsonb;
BEGIN
    SELECT COALESCE(promotions_enabled, TRUE) INTO v_enabled
    FROM public.platform_operational_settings WHERE id = TRUE;

    IF NOT v_enabled OR p_branch_ids IS NULL OR cardinality(p_branch_ids) = 0 THEN
        RETURN '[]'::jsonb;
    END IF;

    WITH branches AS (
        SELECT rb.id AS branch_id, rb.restaurant_id
        FROM public.restaurant_branches rb
        WHERE rb.id = ANY(p_branch_ids)
          AND rb.is_active = TRUE
    ),
    matched AS (
        SELECT
            b.branch_id,
            p.id AS promotion_id,
            p.restaurant_id,
            p.owner_type,
            p.kind,
            p.audience,
            p.min_subtotal_tzs,
            p.discount_percent,
            p.discount_fixed_tzs,
            p.max_discount_tzs,
            p.menu_item_id,
            p.code,
            p.title_en,
            p.title_sw,
            mi.item_name AS dish_name,
            COALESCE(bmi.price_tzs, mi.price_tzs)::INTEGER AS original_price_tzs,
            CASE
                WHEN p.kind = 'DISH_DEAL' AND mi.id IS NOT NULL THEN
                    GREATEST(0, COALESCE(bmi.price_tzs, mi.price_tzs) - LEAST(
                        COALESCE(p.max_discount_tzs, 999999999),
                        CASE
                            WHEN p.discount_percent IS NOT NULL THEN (COALESCE(bmi.price_tzs, mi.price_tzs) * p.discount_percent) / 100
                            ELSE COALESCE(p.discount_fixed_tzs, 0)
                        END
                    ))::INTEGER
                ELSE NULL::INTEGER
            END AS deal_price_tzs
        FROM branches b
        JOIN public.promotions p
          ON (p.restaurant_id IS NULL OR p.restaurant_id = b.restaurant_id)
         AND (p.branch_ids IS NULL OR b.branch_id = ANY(p.branch_ids))
        LEFT JOIN public.menu_items mi ON mi.id = p.menu_item_id
        LEFT JOIN public.branch_menu_item_overrides bmi ON bmi.menu_item_id = mi.id AND bmi.branch_id = b.branch_id
        WHERE p.status = 'ACTIVE'
          AND p.starts_at <= v_now
          AND p.ends_at > v_now
          AND public._is_promotion_eligible_for_user(p, v_user_id, v_now)
    )
    SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
            'branch_id', m.branch_id,
            'promotion_id', m.promotion_id,
            'restaurant_id', m.restaurant_id,
            'owner_type', m.owner_type,
            'kind', m.kind,
            'audience', m.audience,
            'min_subtotal_tzs', m.min_subtotal_tzs,
            'discount_percent', m.discount_percent,
            'discount_fixed_tzs', m.discount_fixed_tzs,
            'max_discount_tzs', m.max_discount_tzs,
            'menu_item_id', m.menu_item_id,
            'original_price_tzs', m.original_price_tzs,
            'deal_price_tzs', m.deal_price_tzs,
            'code', m.code,
            'title_en', m.title_en,
            'title_sw', m.title_sw,
            'label_en', CASE
                WHEN m.kind = 'FREE_DELIVERY' AND m.min_subtotal_tzs > 0 THEN 'Free delivery over TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                WHEN m.kind = 'FREE_DELIVERY' THEN 'Free delivery'
                WHEN m.kind = 'DISH_DEAL' AND m.discount_percent IS NOT NULL THEN m.discount_percent::TEXT || '% off ' || COALESCE(m.dish_name, 'dish')
                WHEN m.discount_fixed_tzs IS NOT NULL AND m.min_subtotal_tzs > 0 THEN 'Save TZS ' || to_char(m.discount_fixed_tzs, 'FM999,999,999') || ' over TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                WHEN m.discount_fixed_tzs IS NOT NULL THEN 'Save TZS ' || to_char(m.discount_fixed_tzs, 'FM999,999,999')
                WHEN m.discount_percent IS NOT NULL AND m.min_subtotal_tzs > 0 THEN m.discount_percent::TEXT || '% off over TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                ELSE COALESCE(m.discount_percent::TEXT || '% off', 'Special offer')
            END,
            'label_sw', CASE
                WHEN m.kind = 'FREE_DELIVERY' AND m.min_subtotal_tzs > 0 THEN 'Usafiri bure juu ya TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                WHEN m.kind = 'FREE_DELIVERY' THEN 'Usafiri bure'
                WHEN m.kind = 'DISH_DEAL' AND m.discount_percent IS NOT NULL THEN 'Punguzo ' || m.discount_percent::TEXT || '% ' || COALESCE(m.dish_name, 'mlo')
                WHEN m.discount_fixed_tzs IS NOT NULL AND m.min_subtotal_tzs > 0 THEN 'Okoa TZS ' || to_char(m.discount_fixed_tzs, 'FM999,999,999') || ' juu ya TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                WHEN m.discount_fixed_tzs IS NOT NULL THEN 'Okoa TZS ' || to_char(m.discount_fixed_tzs, 'FM999,999,999')
                WHEN m.discount_percent IS NOT NULL AND m.min_subtotal_tzs > 0 THEN 'Punguzo ' || m.discount_percent::TEXT || '% juu ya TZS ' || to_char(m.min_subtotal_tzs, 'FM999,999,999')
                ELSE COALESCE('Punguzo ' || m.discount_percent::TEXT || '%', 'Ofa maalum')
            END
        )
    ), '[]'::jsonb)
    INTO v_res
    FROM matched m;

    RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.get_active_offers_for_branches(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_offers_for_branches(UUID[]) TO anon, authenticated, service_role;

��- -   L a t e s t   d e f i n i t i o n   o f   g e t _ d i s c o v e r y _ f e e d  
 - -   F i l e :   s u p a b a s e / m i g r a t i o n s / 2 0 2 6 1 2 1 6 0 0 0 0 0 8 _ p 5 _ 3 _ z o n e _ p a u s e _ d i s c o v e r y _ a n d _ c h e c k o u t . s q l   ( l i n e s   6 - 6 3 5 )  
  
 C R E A T E   O R   R E P L A C E   F U N C T I O N   p u b l i c . g e t _ d i s c o v e r y _ f e e d (  
         p _ l a t           D O U B L E   P R E C I S I O N   D E F A U L T   N U L L ,  
         p _ l n g           D O U B L E   P R E C I S I O N   D E F A U L T   N U L L ,  
         p _ s e r v i c e   T E X T   D E F A U L T   ' D E L I V E R Y ' ,  
         p _ s o r t         T E X T   D E F A U L T   ' R E C O M M E N D E D ' ,  
         p _ f i l t e r s   J S O N B   D E F A U L T   ' { } ' : : j s o n b ,  
         p _ c u r s o r     T E X T   D E F A U L T   N U L L ,  
         p _ l i m i t       I N T E G E R   D E F A U L T   2 0  
 )  
 R E T U R N S   T A B L E   (  
         b r a n c h _ i d                             U U I D ,  
         r e s t a u r a n t _ i d                     V A R C H A R ( 8 0 ) ,  
         r e s t a u r a n t _ n a m e                 T E X T ,  
         s l u g                                       T E X T ,  
         c u i s i n e                                 T E X T ,  
         c o v e r _ i m a g e _ u r l                 T E X T ,  
         c o v e r _ c a r d _ u r l                   T E X T ,  
         l o g o _ u r l                               T E X T ,  
         a r e a _ l a b e l                           T E X T ,  
         b r a n c h _ n a m e                         T E X T ,  
         b r a n c h _ l a t                           D O U B L E   P R E C I S I O N ,  
         b r a n c h _ l n g                           D O U B L E   P R E C I S I O N ,  
         d i s t a n c e _ m                           I N T E G E R ,  
         c a n _ d e l i v e r                         B O O L E A N ,  
         d e l i v e r y _ f e e _ f r o m _ t z s     I N T E G E R ,  
         e t a _ m i n                                 I N T E G E R ,  
         e t a _ m a x                                 I N T E G E R ,  
         o p e n _ n o w                               B O O L E A N ,  
         n e x t _ o p e n _ a t                       T I M E S T A M P T Z ,  
         o p e r a t i o n a l _ m o d e               T E X T ,  
         i s _ p a u s e d                             B O O L E A N ,  
         i s _ b u s y                                 B O O L E A N ,  
         m i n _ p r i c e _ t z s                     I N T E G E R ,  
         r a t i n g                                   N U M E R I C ( 3 , 1 ) ,  
         r e v i e w s _ c o u n t                     I N T E G E R ,  
         i s _ n e w                                   B O O L E A N ,  
         k i t c h e n _ v e r i f i e d               B O O L E A N ,  
         h e a l t h _ l e v e l                       T E X T ,  
         p i c k u p _ e n a b l e d                   B O O L E A N ,  
         d e l i v e r y _ e n a b l e d               B O O L E A N ,  
         d i n e _ i n _ e n a b l e d                 B O O L E A N ,  
         r e s u l t _ g r o u p                       T E X T ,  
         r a n k _ p o s i t i o n                     I N T E G E R ,  
         n e x t _ c u r s o r                         T E X T  
 )  
 L A N G U A G E   p l p g s q l  
 S T A B L E  
 S E C U R I T Y   D E F I N E R  
 S E T   s e a r c h _ p a t h   =   p u b l i c ,   p g _ t e m p  
 A S   $ $  
 D E C L A R E  
         v _ n o w   T I M E S T A M P T Z   : =   c l o c k _ t i m e s t a m p ( ) ;  
         v _ s e r v i c e   T E X T   : =   C A S E   u p p e r ( t r i m ( C O A L E S C E ( p _ s e r v i c e ,   p _ f i l t e r s - > > ' s e r v i c e ' ,   ' D E L I V E R Y ' ) ) )  
                 W H E N   ' P I C K U P '       T H E N   ' P I C K U P '  
                 W H E N   ' T A K E A W A Y '   T H E N   ' P I C K U P '  
                 E L S E   ' D E L I V E R Y '  
         E N D ;  
         v _ s e r v i c e _ e n u m   p u b l i c . b r a n c h _ s e r v i c e _ t y p e _ e n u m ;  
         v _ s o r t   T E X T   : =   C A S E   u p p e r ( t r i m ( C O A L E S C E ( p _ s o r t ,   ' R E C O M M E N D E D ' ) ) )  
                 W H E N   ' N E A R E S T '               T H E N   ' N E A R E S T '  
                 W H E N   ' F A S T E S T '               T H E N   ' F A S T E S T '  
                 W H E N   ' C H E A P E S T '             T H E N   ' C H E A P E S T '  
                 W H E N   ' T O P _ R A T E D '           T H E N   ' T O P _ R A T E D '  
                 W H E N   ' H I G H E S T _ R A T E D '   T H E N   ' T O P _ R A T E D '  
                 E L S E   ' R E C O M M E N D E D '  
         E N D ;  
         v _ f i l t e r s   J S O N B   : =   C O A L E S C E ( p _ f i l t e r s ,   ' { } ' : : j s o n b ) ;  
         v _ l i m i t   I N T E G E R   : =   G R E A T E S T ( 1 ,   L E A S T ( C O A L E S C E ( p _ l i m i t ,   2 0 ) ,   6 0 ) ) ;  
         v _ o f f s e t   I N T E G E R   : =   0 ;  
         v _ m a x _ p r i c e   I N T E G E R   : =   N U L L ;  
         v _ m a x _ d i s t _ m   I N T E G E R   : =   N U L L ;  
         v _ o p e n _ n o w _ o n l y   B O O L E A N   : =   F A L S E ;  
         v _ v e r i f i e d _ k i t c h e n _ o n l y   B O O L E A N   : =   F A L S E ;  
         v _ c u i s i n e _ f i l t e r   T E X T   : =   N U L L ;  
         v _ q u e r y _ f i l t e r   T E X T   : =   N U L L ;  
         v _ w a r d _ f i l t e r   T E X T   : =   N U L L ;  
         v _ b o x _ r a d i u s _ m   D O U B L E   P R E C I S I O N   : =   4 0 0 0 0 . 0 ;  
         v _ l a t _ d e l t a   D O U B L E   P R E C I S I O N   : =   N U L L ;  
         v _ l n g _ d e l t a   D O U B L E   P R E C I S I O N   : =   N U L L ;  
         v _ f r e e _ d a y s   I N T E G E R   : =   3 0 ;  
         v _ d a y _ s t a r t   T I M E S T A M P T Z ;  
         v _ d a y _ e n d   T I M E S T A M P T Z ;  
         v _ l o c a l _ t s   T I M E S T A M P ;  
         v _ d o w   S M A L L I N T ;  
         v _ y e s t e r d a y _ d o w   S M A L L I N T ;  
         v _ c l o c k   T I M E ;  
 B E G I N  
         v _ s e r v i c e _ e n u m   : =   C A S E   W H E N   v _ s e r v i c e   =   ' P I C K U P '  
                 T H E N   ' P I C K U P ' : : p u b l i c . b r a n c h _ s e r v i c e _ t y p e _ e n u m  
                 E L S E   ' R E S T A U R A N T _ D E L I V E R Y ' : : p u b l i c . b r a n c h _ s e r v i c e _ t y p e _ e n u m  
         E N D ;  
  
         I F   p _ c u r s o r   I S   N O T   N U L L   A N D   t r i m ( p _ c u r s o r )   ~   ' ^ [ 0 - 9 ] + $ '   T H E N  
                 v _ o f f s e t   : =   L E A S T ( t r i m ( p _ c u r s o r ) : : I N T E G E R ,   1 0 0 0 0 ) ;  
         E N D   I F ;  
  
         I F   N U L L I F ( t r i m ( C O A L E S C E ( v _ f i l t e r s - > > ' m a x _ p r i c e _ t z s ' ,   ' ' ) ) ,   ' ' )   I S   N O T   N U L L   T H E N  
                 v _ m a x _ p r i c e   : =   ( v _ f i l t e r s - > > ' m a x _ p r i c e _ t z s ' ) : : I N T E G E R ;  
         E N D   I F ;  
         I F   N U L L I F ( t r i m ( C O A L E S C E ( v _ f i l t e r s - > > ' m a x _ d i s t a n c e _ m ' ,   ' ' ) ) ,   ' ' )   I S   N O T   N U L L   T H E N  
                 v _ m a x _ d i s t _ m   : =   ( v _ f i l t e r s - > > ' m a x _ d i s t a n c e _ m ' ) : : I N T E G E R ;  
         E L S I F   N U L L I F ( t r i m ( C O A L E S C E ( v _ f i l t e r s - > > ' m a x _ d i s t a n c e _ k m ' ,   ' ' ) ) ,   ' ' )   I S   N O T   N U L L   T H E N  
                 v _ m a x _ d i s t _ m   : =   R O U N D ( ( ( v _ f i l t e r s - > > ' m a x _ d i s t a n c e _ k m ' ) : : N U M E R I C )   *   1 0 0 0 . 0 ) : : I N T E G E R ;  
         E N D   I F ;  
         v _ o p e n _ n o w _ o n l y   : =   C O A L E S C E ( ( v _ f i l t e r s - > > ' o p e n _ n o w ' ) : : B O O L E A N ,   F A L S E ) ;  
         v _ v e r i f i e d _ k i t c h e n _ o n l y   : =   C O A L E S C E ( ( v _ f i l t e r s - > > ' v e r i f i e d _ k i t c h e n ' ) : : B O O L E A N ,   F A L S E ) ;  
         v _ c u i s i n e _ f i l t e r   : =   N U L L I F ( l o w e r ( t r i m ( C O A L E S C E ( v _ f i l t e r s - > > ' c u i s i n e ' ,   v _ f i l t e r s - > > ' c a t e g o r y ' ,   ' ' ) ) ) ,   ' ' ) ;  
         v _ q u e r y _ f i l t e r   : =   N U L L I F ( l o w e r ( t r i m ( C O A L E S C E ( v _ f i l t e r s - > > ' q u e r y ' ,   ' ' ) ) ) ,   ' ' ) ;  
         v _ w a r d _ f i l t e r   : =   N U L L I F ( l o w e r ( t r i m ( C O A L E S C E ( v _ f i l t e r s - > > ' w a r d ' ,   ' ' ) ) ) ,   ' ' ) ;  
  
         I F   v _ m a x _ d i s t _ m   I S   N O T   N U L L   T H E N  
                 v _ b o x _ r a d i u s _ m   : =   G R E A T E S T ( v _ m a x _ d i s t _ m : : D O U B L E   P R E C I S I O N   +   5 0 0 . 0 ,   1 0 0 0 . 0 ) ;  
         E N D   I F ;  
  
         I F   p _ l a t   I S   N O T   N U L L   A N D   p _ l n g   I S   N O T   N U L L   T H E N  
                 v _ l a t _ d e l t a   : =   v _ b o x _ r a d i u s _ m   /   1 1 1 3 2 0 . 0 ;  
                 v _ l n g _ d e l t a   : =   v _ b o x _ r a d i u s _ m   /   ( 1 1 1 3 2 0 . 0   *   G R E A T E S T ( 0 . 2 ,   c o s ( r a d i a n s ( p _ l a t ) ) ) ) ;  
         E N D   I F ;  
  
         S E L E C T   G R E A T E S T ( 1 ,   C O A L E S C E ( n e w _ r e s t a u r a n t _ f r e e _ d a y s ,   3 0 ) )  
         I N T O   v _ f r e e _ d a y s  
         F R O M   p u b l i c . p l a t f o r m _ f i n a n c i a l _ s e t t i n g s  
         W H E R E   i d   =   T R U E ;  
  
         v _ l o c a l _ t s   : =   v _ n o w   A T   T I M E   Z O N E   ' A f r i c a / D a r _ e s _ S a l a a m ' ;  
         v _ d o w   : =   E X T R A C T ( D O W   F R O M   v _ l o c a l _ t s ) : : S M A L L I N T ;  
         v _ y e s t e r d a y _ d o w   : =   ( ( v _ d o w   +   6 )   %   7 ) : : S M A L L I N T ;  
         v _ c l o c k   : =   v _ l o c a l _ t s : : T I M E ;  
  
         v _ d a y _ s t a r t   : =   d a t e _ t r u n c ( ' d a y ' ,   v _ l o c a l _ t s )   A T   T I M E   Z O N E   ' A f r i c a / D a r _ e s _ S a l a a m ' ;  
         v _ d a y _ e n d   : =   v _ d a y _ s t a r t   +   I N T E R V A L   ' 1   d a y ' ;  
  
         R E T U R N   Q U E R Y  
         W I T H   b b o x _ b r a n c h e s   A S   M A T E R I A L I Z E D   (  
                 S E L E C T  
                         b . i d   A S   b r a n c h _ i d ,  
                         b . r e s t a u r a n t _ i d ,  
                         b . n a m e   A S   b r a n c h _ n a m e ,  
                         b . w a r d ,  
                         b . d i s t r i c t ,  
                         b . l a t i t u d e : : D O U B L E   P R E C I S I O N   A S   b _ l a t ,  
                         b . l o n g i t u d e : : D O U B L E   P R E C I S I O N   A S   b _ l n g ,  
                         b . o p e r a t i o n a l _ m o d e ,  
                         b . p a u s e d _ u n t i l ,  
                         b . b u s y _ u n t i l ,  
                         b . b u s y _ d e l a y _ m i n u t e s ,  
                         b . b a s e _ p r e p _ m i n u t e s ,  
                         b . o p e n i n g _ h o u r s ,  
                         b . p i c k u p _ e n a b l e d ,  
                         b . d e l i v e r y _ e n a b l e d ,  
                         b . d i n e _ i n _ e n a b l e d ,  
                         r . n a m e : : T E X T   A S   r e s t a u r a n t _ n a m e ,  
                         r . s l u g : : T E X T   A S   s l u g ,  
                         r . c u i s i n e : : T E X T   A S   c u i s i n e ,  
                         r . t a g s ,  
                         r . s p e c i a l i s t _ c a t e g o r y ,  
                         C O A L E S C E ( r . a p p r o v e d _ s t o r e f r o n t _ u r l ,   r . c o v e r _ i m a g e _ u r l ) : : T E X T   A S   c o v e r _ i m a g e _ u r l ,  
                         r . c o v e r _ c a r d _ u r l : : T E X T   A S   c o v e r _ c a r d _ u r l ,  
                         r . l o g o _ u r l : : T E X T   A S   l o g o _ u r l ,  
                         r . m i n _ p r i c e _ t z s   A S   c a c h e d _ m i n _ p r i c e _ t z s ,  
                         r . l a u n c h e d _ a t ,  
                         C O A L E S C E ( r . k i t c h e n _ v e r i f i e d ,   F A L S E )   A S   k i t c h e n _ v e r i f i e d ,  
                         C O A L E S C E ( r . h e a l t h _ l e v e l ,   ' I N S U F F I C I E N T _ D A T A ' ) : : T E X T   A S   h e a l t h _ l e v e l ,  
                         C O A L E S C E ( r . h e a l t h _ b o o s t _ s u p p r e s s e d ,   F A L S E )   A S   h e a l t h _ b o o s t _ s u p p r e s s e d ,  
                         C A S E  
                                 W H E N   p _ l a t   I S   N O T   N U L L   A N D   p _ l n g   I S   N O T   N U L L   A N D   b . l a t i t u d e   I S   N O T   N U L L   A N D   b . l o n g i t u d e   I S   N O T   N U L L   T H E N  
                                         R O U N D (  
                                                 6 3 7 1 0 0 0 . 0   *   2 . 0   *   a s i n ( s q r t (  
                                                         L E A S T ( 1 . 0 ,  
                                                                 p o w e r ( s i n ( r a d i a n s ( ( b . l a t i t u d e : : D O U B L E   P R E C I S I O N   -   p _ l a t )   /   2 . 0 ) ) ,   2 )   +  
                                                                 c o s ( r a d i a n s ( p _ l a t ) )   *   c o s ( r a d i a n s ( b . l a t i t u d e : : D O U B L E   P R E C I S I O N ) )   *  
                                                                 p o w e r ( s i n ( r a d i a n s ( ( b . l o n g i t u d e : : D O U B L E   P R E C I S I O N   -   p _ l n g )   /   2 . 0 ) ) ,   2 )  
                                                         )  
                                                 ) )  
                                         ) : : I N T E G E R  
                                 E L S E   N U L L  
                         E N D   A S   d i s t a n c e _ m  
                 F R O M   p u b l i c . r e s t a u r a n t _ b r a n c h e s   b  
                 J O I N   p u b l i c . r e s t a u r a n t s   r   O N   r . i d   =   b . r e s t a u r a n t _ i d  
                 W H E R E   b . i s _ a c t i v e   =   T R U E  
                     A N D   r . i s _ a c t i v e   =   T R U E  
                     A N D   r . i s _ p u b l i s h e d   =   T R U E  
                     A N D   r . i s _ v e r i f i e d   =   T R U E  
                     A N D   r . v e r i f i c a t i o n _ s t a t u s   =   ' V E R I F I E D ' : : p u b l i c . v e r i f i c a t i o n _ s t a t u s _ e n u m  
                     A N D   r . l a u n c h _ s t a t u s   =   ' P U B L I S H E D '  
                     A N D   r . a r c h i v e d _ a t   I S   N U L L  
                     A N D   r . n a m e   N O T   I L I K E   ' [ D E L E T E D ] % '  
                     A N D   ( v _ s e r v i c e   < >   ' P I C K U P '   O R   b . p i c k u p _ e n a b l e d   =   T R U E )  
                     A N D   ( v _ s e r v i c e   < >   ' D E L I V E R Y '   O R   b . d e l i v e r y _ e n a b l e d   =   T R U E   O R   b . p i c k u p _ e n a b l e d   =   T R U E )  
                     A N D   (  
                             p _ l a t   I S   N U L L   O R   p _ l n g   I S   N U L L  
                             O R   (  
                                     b . l a t i t u d e   I S   N O T   N U L L  
                                     A N D   b . l o n g i t u d e   I S   N O T   N U L L  
                                     A N D   b . l a t i t u d e   B E T W E E N   ( p _ l a t   -   v _ l a t _ d e l t a )   A N D   ( p _ l a t   +   v _ l a t _ d e l t a )  
                                     A N D   b . l o n g i t u d e   B E T W E E N   ( p _ l n g   -   v _ l n g _ d e l t a )   A N D   ( p _ l n g   +   v _ l n g _ d e l t a )  
                             )  
                     )  
                     A N D   ( N O T   v _ v e r i f i e d _ k i t c h e n _ o n l y   O R   C O A L E S C E ( r . k i t c h e n _ v e r i f i e d ,   F A L S E )   =   T R U E )  
         ) ,  
         c a n d i d a t e _ i d s   A S   M A T E R I A L I Z E D   (  
                 S E L E C T   D I S T I N C T   b b . b r a n c h _ i d ,   b b . r e s t a u r a n t _ i d   F R O M   b b o x _ b r a n c h e s   b b  
         ) ,  
         - -   S e t - b a s e d   s t r u c t u r e d   h o u r s   l o o k u p   ( e x a c t   c h e c k o u t   r u l e s :   m a p p e d   s e r v i c e   - >   P I C K U P   - >   l e g a c y   J S O N B   - >   o p e n )  
         s t r u c t u r e d _ h o u r s   A S   M A T E R I A L I Z E D   (  
                 S E L E C T  
                         b o h . b r a n c h _ i d ,  
                         B O O L _ O R ( b o h . s e r v i c e _ t y p e   =   v _ s e r v i c e _ e n u m )   A S   h a s _ e x a c t _ s e r v i c e ,  
                         B O O L _ O R ( b o h . s e r v i c e _ t y p e   =   ' P I C K U P ' : : p u b l i c . b r a n c h _ s e r v i c e _ t y p e _ e n u m )   A S   h a s _ p i c k u p _ s e r v i c e ,  
                         B O O L _ O R (  
                                 b o h . s e r v i c e _ t y p e   =   v _ s e r v i c e _ e n u m  
                                 A N D   b o h . d a y _ o f _ w e e k   =   v _ y e s t e r d a y _ d o w  
                                 A N D   N O T   b o h . i s _ c l o s e d  
                                 A N D   b o h . c l o s e s _ a t   <   b o h . o p e n s _ a t  
                                 A N D   v _ c l o c k   <   b o h . c l o s e s _ a t  
                         )   A S   e x a c t _ y _ o v e r n i g h t _ o p e n ,  
                         B O O L _ O R (  
                                 b o h . s e r v i c e _ t y p e   =   v _ s e r v i c e _ e n u m  
                                 A N D   b o h . d a y _ o f _ w e e k   =   v _ d o w  
                                 A N D   N O T   b o h . i s _ c l o s e d  
                                 A N D   (  
                                         ( b o h . c l o s e s _ a t   <   b o h . o p e n s _ a t   A N D   v _ c l o c k   > =   b o h . o p e n s _ a t )  
                                         O R   ( b o h . c l o s e s _ a t   > =   b o h . o p e n s _ a t   A N D   v _ c l o c k   > =   b o h . o p e n s _ a t   A N D   v _ c l o c k   <   b o h . c l o s e s _ a t )  
                                 )  
                         )   A S   e x a c t _ t o d a y _ o p e n ,  
                         B O O L _ O R (  
                                 b o h . s e r v i c e _ t y p e   =   ' P I C K U P ' : : p u b l i c . b r a n c h _ s e r v i c e _ t y p e _ e n u m  
                                 A N D   b o h . d a y _ o f _ w e e k   =   v _ y e s t e r d a y _ d o w  
                                 A N D   N O T   b o h . i s _ c l o s e d  
                                 A N D   b o h . c l o s e s _ a t   <   b o h . o p e n s _ a t  
                                 A N D   v _ c l o c k   <   b o h . c l o s e s _ a t  
                         )   A S   p i c k u p _ y _ o v e r n i g h t _ o p e n ,  
                         B O O L _ O R (  
                                 b o h . s e r v i c e _ t y p e   =   ' P I C K U P ' : : p u b l i c . b r a n c h _ s e r v i c e _ t y p e _ e n u m  
                                 A N D   b o h . d a y _ o f _ w e e k   =   v _ d o w  
                                 A N D   N O T   b o h . i s _ c l o s e d  
                                 A N D   (  
                                         ( b o h . c l o s e s _ a t   <   b o h . o p e n s _ a t   A N D   v _ c l o c k   > =   b o h . o p e n s _ a t )  
                                         O R   ( b o h . c l o s e s _ a t   > =   b o h . o p e n s _ a t   A N D   v _ c l o c k   > =   b o h . o p e n s _ a t   A N D   v _ c l o c k   <   b o h . c l o s e s _ a t )  
                                 )  
                         )   A S   p i c k u p _ t o d a y _ o p e n  
                 F R O M   p u b l i c . b r a n c h _ o p e r a t i n g _ h o u r s   b o h  
                 W H E R E   b o h . b r a n c h _ i d   I N   ( S E L E C T   c i . b r a n c h _ i d   F R O M   c a n d i d a t e _ i d s   c i )  
                     A N D   b o h . s e r v i c e _ t y p e   I N   ( v _ s e r v i c e _ e n u m ,   ' P I C K U P ' : : p u b l i c . b r a n c h _ s e r v i c e _ t y p e _ e n u m )  
                 G R O U P   B Y   b o h . b r a n c h _ i d  
         ) ,  
         p r e p _ s t a t s   A S   M A T E R I A L I Z E D   (  
                 S E L E C T  
                         o . b r a n c h _ i d ,  
                         P E R C E N T I L E _ C O N T ( 0 . 5 )   W I T H I N   G R O U P   (  
                                 O R D E R   B Y   L E A S T ( 9 0 . 0 ,   G R E A T E S T ( 5 . 0 ,   E X T R A C T ( E P O C H   F R O M   ( o . r e a d y _ a t   -   o . a c c e p t e d _ a t ) )   /   6 0 . 0 ) )  
                         )   A S   m e d i a n _ p r e p _ m i n  
                 F R O M   p u b l i c . o r d e r s   o  
                 W H E R E   o . b r a n c h _ i d   I N   ( S E L E C T   c i . b r a n c h _ i d   F R O M   c a n d i d a t e _ i d s   c i )  
                     A N D   o . a c c e p t e d _ a t   I S   N O T   N U L L  
                     A N D   o . r e a d y _ a t   I S   N O T   N U L L  
                     A N D   o . r e a d y _ a t   >   o . a c c e p t e d _ a t  
                     A N D   o . c r e a t e d _ a t   > =   ( v _ n o w   -   I N T E R V A L   ' 3 0   d a y s ' )  
                 G R O U P   B Y   o . b r a n c h _ i d  
         ) ,  
         r e v i e w _ s t a t s   A S   M A T E R I A L I Z E D   (  
                 S E L E C T  
                         r v . r e s t a u r a n t _ i d ,  
                         C O U N T ( * ) : : I N T E G E R   A S   p u b _ r e v i e w s _ c o u n t ,  
                         R O U N D ( A V G ( r v . r a t i n g ) : : N U M E R I C ,   1 )   A S   p u b _ a v g _ r a t i n g  
                 F R O M   p u b l i c . r e v i e w s   r v  
                 W H E R E   r v . r e s t a u r a n t _ i d   I N   ( S E L E C T   c i . r e s t a u r a n t _ i d   F R O M   c a n d i d a t e _ i d s   c i )  
                     A N D   r v . v i s i b i l i t y _ s t a t u s   =   ' P U B L I S H E D '  
                 G R O U P   B Y   r v . r e s t a u r a n t _ i d  
         ) ,  
         m i s s e d _ t o d a y _ s t a t s   A S   M A T E R I A L I Z E D   (  
                 S E L E C T  
                         o . r e s t a u r a n t _ i d ,  
                         C O U N T ( * ) : : I N T E G E R   A S   m i s s e d _ t o d a y  
                 F R O M   p u b l i c . o r d e r s   o  
                 W H E R E   o . r e s t a u r a n t _ i d   I N   ( S E L E C T   c i . r e s t a u r a n t _ i d   F R O M   c a n d i d a t e _ i d s   c i )  
                     A N D   o . s t a t u s   =   ' C A N C E L L E D ' : : p u b l i c . o r d e r _ s t a t u s _ e n u m  
                     A N D   o . c a n c e l l a t i o n _ s o u r c e   =   ' S Y S T E M '  
                     A N D   o . a c c e p t e d _ a t   I S   N U L L  
                     A N D   o . a c c e p t _ b y _ a t   I S   N O T   N U L L  
                     A N D   o . c r e a t e d _ a t   > =   v _ d a y _ s t a r t  
                     A N D   o . c r e a t e d _ a t   <   v _ d a y _ e n d  
                 G R O U P   B Y   o . r e s t a u r a n t _ i d  
         ) ,  
         l a t e s t _ h e a l t h   A S   M A T E R I A L I Z E D   (  
                 S E L E C T   D I S T I N C T   O N   ( h s . r e s t a u r a n t _ i d )  
                         h s . r e s t a u r a n t _ i d ,  
                         h s . l a t e _ r e a d y _ r a t e _ p c t  
                 F R O M   p u b l i c . r e s t a u r a n t _ h e a l t h _ s n a p s h o t s   h s  
                 W H E R E   h s . r e s t a u r a n t _ i d   I N   ( S E L E C T   c i . r e s t a u r a n t _ i d   F R O M   c a n d i d a t e _ i d s   c i )  
                 O R D E R   B Y   h s . r e s t a u r a n t _ i d ,   h s . s n a p s h o t _ d a t e   D E S C  
         ) ,  
         b r a n c h _ z o n e _ m a t c h   A S   M A T E R I A L I Z E D   (  
                 S E L E C T  
                         b d z . b r a n c h _ i d ,  
                         M I N ( b d z . f e e _ t z s ) : : I N T E G E R   A S   z o n e _ m i n _ f e e _ t z s  
                 F R O M   p u b l i c . b r a n c h _ d e l i v e r y _ z o n e s   b d z  
                 W H E R E   v _ w a r d _ f i l t e r   I S   N O T   N U L L  
                     A N D   b d z . i s _ a c t i v e   =   T R U E  
                     A N D   b d z . b r a n c h _ i d   I N   ( S E L E C T   c i . b r a n c h _ i d   F R O M   c a n d i d a t e _ i d s   c i )  
                     A N D   (  
                             l o w e r ( b d z . z o n e _ n a m e )   =   v _ w a r d _ f i l t e r  
                             O R   E X I S T S   (  
                                     S E L E C T   1  
                                     F R O M   u n n e s t ( b d z . s u p p o r t e d _ w a r d s )   w  
                                     W H E R E   l o w e r ( t r i m ( w ) )   =   v _ w a r d _ f i l t e r  
                             )  
                     )  
                 G R O U P   B Y   b d z . b r a n c h _ i d  
         ) ,  
         l e g a c y _ h o u r s _ e v a l   A S   (  
                 S E L E C T  
                         b b . b r a n c h _ i d ,  
                         C A S E   W H E N   v _ y e s t e r d a y _ d o w   B E T W E E N   1   A N D   5   T H E N   b b . o p e n i n g _ h o u r s - > > ' m o n _ f r i '   E L S E   b b . o p e n i n g _ h o u r s - > > ' s a t _ s u n '   E N D   A S   y _ r a n g e ,  
                         C A S E   W H E N   v _ d o w   B E T W E E N   1   A N D   5   T H E N   b b . o p e n i n g _ h o u r s - > > ' m o n _ f r i '   E L S E   b b . o p e n i n g _ h o u r s - > > ' s a t _ s u n '   E N D   A S   t _ r a n g e  
                 F R O M   b b o x _ b r a n c h e s   b b  
         ) ,  
         e v a l u a t e d   A S   (  
                 S E L E C T  
                         b b . b r a n c h _ i d ,  
                         b b . r e s t a u r a n t _ i d ,  
                         b b . r e s t a u r a n t _ n a m e ,  
                         b b . s l u g ,  
                         b b . c u i s i n e ,  
                         b b . c o v e r _ i m a g e _ u r l ,  
                         b b . c o v e r _ c a r d _ u r l ,  
                         b b . l o g o _ u r l ,  
                         C O A L E S C E ( N U L L I F ( t r i m ( b b . w a r d ) ,   ' ' ) ,   N U L L I F ( t r i m ( b b . d i s t r i c t ) ,   ' ' ) ) : : T E X T   A S   a r e a _ l a b e l ,  
                         b b . b r a n c h _ n a m e : : T E X T   A S   b r a n c h _ n a m e ,  
                         b b . b _ l a t   A S   b r a n c h _ l a t ,  
                         b b . b _ l n g   A S   b r a n c h _ l n g ,  
                         b b . d i s t a n c e _ m ,  
                         (  
                                 b b . d e l i v e r y _ e n a b l e d   =   T R U E  
                                 A N D   (  
                                         (  
                                                 b d p . b r a n c h _ i d   I S   N O T   N U L L  
                                                 A N D   b d p . c o n f i g u r a t i o n _ c o n f i r m e d   =   T R U E  
                                                 A N D   ( b b . d i s t a n c e _ m   I S   N U L L   O R   b b . d i s t a n c e _ m   < =   b d p . m a x _ d e l i v e r y _ d i s t a n c e _ m e t e r s )  
                                         )  
                                         O R   ( b z m . b r a n c h _ i d   I S   N O T   N U L L )  
                                 )  
                                 A N D   ( p _ l a t   I S   N U L L   O R   p _ l n g   I S   N U L L   O R   N O T   E X I S T S   ( S E L E C T   1   F R O M   p u b l i c . _ p a u s e d _ z o n e _ f o r _ p o i n t ( p _ l a t ,   p _ l n g ,   ' D E L I V E R Y _ I N T O _ A R E A ' ) ) )  
                         )   A S   c a n _ d e l i v e r ,  
                         C A S E  
                                 W H E N   b b . d e l i v e r y _ e n a b l e d   =   T R U E  
                                           A N D   b d p . b r a n c h _ i d   I S   N O T   N U L L  
                                           A N D   b d p . c o n f i g u r a t i o n _ c o n f i r m e d   =   T R U E  
                                           A N D   ( b b . d i s t a n c e _ m   I S   N U L L   O R   b b . d i s t a n c e _ m   < =   b d p . m a x _ d e l i v e r y _ d i s t a n c e _ m e t e r s )  
                                 T H E N  
                                         L E A S T (  
                                                 b d p . m a x i m u m _ f e e _ t z s ,  
                                                 G R E A T E S T (  
                                                         b d p . m i n i m u m _ f e e _ t z s ,  
                                                         b d p . b a s e _ f e e _ t z s   +   (  
                                                                 C A S E  
                                                                         W H E N   G R E A T E S T ( 0 ,   C E I L ( C O A L E S C E ( b b . d i s t a n c e _ m ,   0 )   *   1 . 3 )   -   b d p . i n c l u d e d _ d i s t a n c e _ m e t e r s )   >   0  
                                                                                   A N D   b d p . b i l l i n g _ i n c r e m e n t _ m e t e r s   >   0  
                                                                         T H E N   C E I L (  
                                                                                 G R E A T E S T ( 0 ,   C E I L ( C O A L E S C E ( b b . d i s t a n c e _ m ,   0 )   *   1 . 3 )   -   b d p . i n c l u d e d _ d i s t a n c e _ m e t e r s ) : : N U M E R I C  
                                                                                 /   b d p . b i l l i n g _ i n c r e m e n t _ m e t e r s : : N U M E R I C  
                                                                         ) : : I N T E G E R   *   b d p . f e e _ p e r _ i n c r e m e n t _ t z s  
                                                                         E L S E   0  
                                                                 E N D  
                                                         )  
                                                 )  
                                         ) : : I N T E G E R  
                                 W H E N   b b . d e l i v e r y _ e n a b l e d   =   T R U E   A N D   b z m . b r a n c h _ i d   I S   N O T   N U L L   T H E N  
                                         b z m . z o n e _ m i n _ f e e _ t z s  
                                 E L S E   N U L L  
                         E N D   A S   d e l i v e r y _ f e e _ f r o m _ t z s ,  
                         G R E A T E S T (  
                                 1 0 ,  
                                 R O U N D (  
                                         C O A L E S C E ( p s . m e d i a n _ p r e p _ m i n ,   b b . b a s e _ p r e p _ m i n u t e s : : D O U B L E   P R E C I S I O N ,   2 0 . 0 )  
                                         +   C A S E  
                                                 W H E N   b b . o p e r a t i o n a l _ m o d e   =   ' B U S Y ' : : p u b l i c . b r a n c h _ o p e r a t i o n a l _ m o d e _ e n u m  
                                                           A N D   ( b b . b u s y _ u n t i l   I S   N U L L   O R   b b . b u s y _ u n t i l   >   v _ n o w )  
                                                 T H E N   C O A L E S C E ( b b . b u s y _ d e l a y _ m i n u t e s ,   0 )  
                                                 E L S E   0  
                                             E N D  
                                 ) : : I N T E G E R  
                                 +   C A S E  
                                         W H E N   v _ s e r v i c e   =   ' D E L I V E R Y '   A N D   b b . d i s t a n c e _ m   I S   N O T   N U L L  
                                         T H E N   C E I L ( b b . d i s t a n c e _ m : : N U M E R I C   /   3 0 0 . 0 ) : : I N T E G E R  
                                         E L S E   0  
                                     E N D  
                         ) : : I N T E G E R   A S   b a s e _ e t a _ m i n ,  
                         - -   S e t - b a s e d   o p e n _ n o w   e v a l u a t i o n   ( i d e n t i c a l   r u l e s   t o   i s _ b r a n c h _ o p e n _ a t )  
                         (  
                                 b b . o p e r a t i o n a l _ m o d e   < >   ' C L O S E D ' : : p u b l i c . b r a n c h _ o p e r a t i o n a l _ m o d e _ e n u m  
                                 A N D   N O T   (  
                                         b b . o p e r a t i o n a l _ m o d e   =   ' P A U S E D ' : : p u b l i c . b r a n c h _ o p e r a t i o n a l _ m o d e _ e n u m  
                                         A N D   ( b b . p a u s e d _ u n t i l   I S   N U L L   O R   b b . p a u s e d _ u n t i l   >   v _ n o w )  
                                 )  
                                 A N D   (  
                                         C A S E  
                                                 W H E N   s h . h a s _ e x a c t _ s e r v i c e   T H E N   ( C O A L E S C E ( s h . e x a c t _ y _ o v e r n i g h t _ o p e n ,   F A L S E )   O R   C O A L E S C E ( s h . e x a c t _ t o d a y _ o p e n ,   F A L S E ) )  
                                                 W H E N   s h . h a s _ p i c k u p _ s e r v i c e   T H E N   ( C O A L E S C E ( s h . p i c k u p _ y _ o v e r n i g h t _ o p e n ,   F A L S E )   O R   C O A L E S C E ( s h . p i c k u p _ t o d a y _ o p e n ,   F A L S E ) )  
                                                 W H E N   b b . o p e n i n g _ h o u r s   I S   N U L L   O R   b b . o p e n i n g _ h o u r s   =   ' { } ' : : j s o n b   T H E N   T R U E  
                                                 W H E N   N U L L I F ( t r i m ( C O A L E S C E ( l h e . y _ r a n g e ,   ' ' ) ) ,   ' ' )   I S   N U L L   A N D   N U L L I F ( t r i m ( C O A L E S C E ( l h e . t _ r a n g e ,   ' ' ) ) ,   ' ' )   I S   N U L L   T H E N   T R U E  
                                                 W H E N   l h e . y _ r a n g e   ~   ' ^ [ 0 - 9 ] { 2 } : [ 0 - 9 ] { 2 } - [ 0 - 9 ] { 2 } : [ 0 - 9 ] { 2 } $ '  
                                                           A N D   s p l i t _ p a r t ( l h e . y _ r a n g e ,   ' - ' ,   2 ) : : T I M E   <   s p l i t _ p a r t ( l h e . y _ r a n g e ,   ' - ' ,   1 ) : : T I M E  
                                                           A N D   v _ c l o c k   <   s p l i t _ p a r t ( l h e . y _ r a n g e ,   ' - ' ,   2 ) : : T I M E  
                                                 T H E N   T R U E  
                                                 W H E N   N U L L I F ( t r i m ( C O A L E S C E ( l h e . t _ r a n g e ,   ' ' ) ) ,   ' ' )   I S   N U L L   T H E N   T R U E  
                                                 W H E N   l o w e r ( t r i m ( l h e . t _ r a n g e ) )   =   ' c l o s e d '   T H E N   F A L S E  
                                                 W H E N   l h e . t _ r a n g e   ~   ' ^ [ 0 - 9 ] { 2 } : [ 0 - 9 ] { 2 } - [ 0 - 9 ] { 2 } : [ 0 - 9 ] { 2 } $ '   T H E N  
                                                         C A S E  
                                                                 W H E N   s p l i t _ p a r t ( l h e . t _ r a n g e ,   ' - ' ,   2 ) : : T I M E   <   s p l i t _ p a r t ( l h e . t _ r a n g e ,   ' - ' ,   1 ) : : T I M E  
                                                                 T H E N   v _ c l o c k   > =   s p l i t _ p a r t ( l h e . t _ r a n g e ,   ' - ' ,   1 ) : : T I M E  
                                                                 E L S E   v _ c l o c k   > =   s p l i t _ p a r t ( l h e . t _ r a n g e ,   ' - ' ,   1 ) : : T I M E   A N D   v _ c l o c k   <   s p l i t _ p a r t ( l h e . t _ r a n g e ,   ' - ' ,   2 ) : : T I M E  
                                                         E N D  
                                                 E L S E   T R U E  
                                         E N D  
                                 )  
                         )   A S   o p e n _ n o w ,  
                         b b . o p e r a t i o n a l _ m o d e : : T E X T   A S   o p e r a t i o n a l _ m o d e ,  
                         (  
                                 b b . o p e r a t i o n a l _ m o d e   =   ' P A U S E D ' : : p u b l i c . b r a n c h _ o p e r a t i o n a l _ m o d e _ e n u m  
                                 A N D   ( b b . p a u s e d _ u n t i l   I S   N U L L   O R   b b . p a u s e d _ u n t i l   >   v _ n o w )  
                         )   A S   i s _ p a u s e d ,  
                         (  
                                 b b . o p e r a t i o n a l _ m o d e   =   ' B U S Y ' : : p u b l i c . b r a n c h _ o p e r a t i o n a l _ m o d e _ e n u m  
                                 A N D   ( b b . b u s y _ u n t i l   I S   N U L L   O R   b b . b u s y _ u n t i l   >   v _ n o w )  
                         )   A S   i s _ b u s y ,  
                         b b . c a c h e d _ m i n _ p r i c e _ t z s   A S   m i n _ p r i c e _ t z s ,  
                         C O A L E S C E ( r s . p u b _ r e v i e w s _ c o u n t ,   0 ) : : I N T E G E R   A S   r e v i e w s _ c o u n t ,  
                         C A S E  
                                 W H E N   C O A L E S C E ( r s . p u b _ r e v i e w s _ c o u n t ,   0 )   > =   3   T H E N   r s . p u b _ a v g _ r a t i n g : : N U M E R I C ( 3 , 1 )  
                                 E L S E   N U L L  
                         E N D   A S   r a t i n g ,  
                         (  
                                 b b . l a u n c h e d _ a t   I S   N O T   N U L L  
                                 A N D   v _ n o w   > =   b b . l a u n c h e d _ a t  
                                 A N D   v _ n o w   <   ( b b . l a u n c h e d _ a t   +   m a k e _ i n t e r v a l ( d a y s   = >   v _ f r e e _ d a y s ) )  
                         )   A S   i s _ n e w ,  
                         (  
                                 b b . l a u n c h e d _ a t   I S   N O T   N U L L  
                                 A N D   v _ n o w   > =   b b . l a u n c h e d _ a t  
                                 A N D   v _ n o w   <   ( b b . l a u n c h e d _ a t   +   m a k e _ i n t e r v a l ( d a y s   = >   v _ f r e e _ d a y s ) )  
                                 A N D   N O T   b b . h e a l t h _ b o o s t _ s u p p r e s s e d  
                                 A N D   N O T   ( C O A L E S C E ( r s . p u b _ r e v i e w s _ c o u n t ,   0 )   > =   5   A N D   C O A L E S C E ( r s . p u b _ a v g _ r a t i n g ,   5 . 0 )   <   3 . 8 )  
                                 A N D   C O A L E S C E ( m t . m i s s e d _ t o d a y ,   0 )   <   2  
                         )   A S   b o o s t _ e l i g i b l e ,  
                         b b . k i t c h e n _ v e r i f i e d ,  
                         b b . h e a l t h _ l e v e l ,  
                         C O A L E S C E ( l h . l a t e _ r e a d y _ r a t e _ p c t ,   1 0 . 0 )   A S   l a t e _ r e a d y _ r a t e _ p c t ,  
                         b b . p i c k u p _ e n a b l e d ,  
                         b b . d e l i v e r y _ e n a b l e d ,  
                         b b . d i n e _ i n _ e n a b l e d  
                 F R O M   b b o x _ b r a n c h e s   b b  
                 L E F T   J O I N   s t r u c t u r e d _ h o u r s   s h   O N   s h . b r a n c h _ i d   =   b b . b r a n c h _ i d  
                 L E F T   J O I N   l e g a c y _ h o u r s _ e v a l   l h e   O N   l h e . b r a n c h _ i d   =   b b . b r a n c h _ i d  
                 L E F T   J O I N   p u b l i c . b r a n c h _ d e l i v e r y _ p r i c i n g   b d p   O N   b d p . b r a n c h _ i d   =   b b . b r a n c h _ i d  
                 L E F T   J O I N   p r e p _ s t a t s   p s   O N   p s . b r a n c h _ i d   =   b b . b r a n c h _ i d  
                 L E F T   J O I N   r e v i e w _ s t a t s   r s   O N   r s . r e s t a u r a n t _ i d   =   b b . r e s t a u r a n t _ i d  
                 L E F T   J O I N   m i s s e d _ t o d a y _ s t a t s   m t   O N   m t . r e s t a u r a n t _ i d   =   b b . r e s t a u r a n t _ i d  
                 L E F T   J O I N   l a t e s t _ h e a l t h   l h   O N   l h . r e s t a u r a n t _ i d   =   b b . r e s t a u r a n t _ i d  
                 L E F T   J O I N   b r a n c h _ z o n e _ m a t c h   b z m   O N   b z m . b r a n c h _ i d   =   b b . b r a n c h _ i d  
                 W H E R E   ( v _ m a x _ d i s t _ m   I S   N U L L   O R   ( b b . d i s t a n c e _ m   I S   N O T   N U L L   A N D   b b . d i s t a n c e _ m   < =   v _ m a x _ d i s t _ m ) )  
                     A N D   ( v _ m a x _ p r i c e   I S   N U L L   O R   ( b b . c a c h e d _ m i n _ p r i c e _ t z s   I S   N O T   N U L L   A N D   b b . c a c h e d _ m i n _ p r i c e _ t z s   < =   v _ m a x _ p r i c e ) )  
                     A N D   (  
                             v _ c u i s i n e _ f i l t e r   I S   N U L L  
                             O R   l o w e r ( C O A L E S C E ( b b . c u i s i n e ,   ' ' ) )   L I K E   ' % '   | |   v _ c u i s i n e _ f i l t e r   | |   ' % '  
                             O R   l o w e r ( C O A L E S C E ( b b . s p e c i a l i s t _ c a t e g o r y ,   ' ' ) )   L I K E   ' % '   | |   v _ c u i s i n e _ f i l t e r   | |   ' % '  
                             O R   E X I S T S   (  
                                     S E L E C T   1   F R O M   u n n e s t ( C O A L E S C E ( b b . t a g s ,   ' { } ' : : t e x t [ ] ) )   t g  
                                     W H E R E   l o w e r ( t g )   L I K E   ' % '   | |   v _ c u i s i n e _ f i l t e r   | |   ' % '  
                             )  
                             O R   E X I S T S   (  
                                     S E L E C T   1  
                                     F R O M   p u b l i c . m e n u _ i t e m s   m i  
                                     W H E R E   m i . r e s t a u r a n t _ i d   =   b b . r e s t a u r a n t _ i d  
                                         A N D   m i . i s _ a v a i l a b l e   =   T R U E  
                                         A N D   m i . i s _ a r c h i v e d   =   F A L S E  
                                         A N D   (  
                                                 l o w e r ( m i . n a m e _ e n )   L I K E   ' % '   | |   v _ c u i s i n e _ f i l t e r   | |   ' % '  
                                                 O R   l o w e r ( m i . n a m e _ s w )   L I K E   ' % '   | |   v _ c u i s i n e _ f i l t e r   | |   ' % '  
                                         )  
                             )  
                     )  
                     A N D   (  
                             v _ q u e r y _ f i l t e r   I S   N U L L  
                             O R   l o w e r ( b b . r e s t a u r a n t _ n a m e )   L I K E   ' % '   | |   v _ q u e r y _ f i l t e r   | |   ' % '  
                             O R   l o w e r ( C O A L E S C E ( b b . c u i s i n e ,   ' ' ) )   L I K E   ' % '   | |   v _ q u e r y _ f i l t e r   | |   ' % '  
                             O R   l o w e r ( C O A L E S C E ( b b . w a r d ,   ' ' ) )   L I K E   ' % '   | |   v _ q u e r y _ f i l t e r   | |   ' % '  
                             O R   l o w e r ( C O A L E S C E ( b b . d i s t r i c t ,   ' ' ) )   L I K E   ' % '   | |   v _ q u e r y _ f i l t e r   | |   ' % '  
                             O R   E X I S T S   (  
                                     S E L E C T   1  
                                     F R O M   p u b l i c . m e n u _ i t e m s   m i  
                                     W H E R E   m i . r e s t a u r a n t _ i d   =   b b . r e s t a u r a n t _ i d  
                                         A N D   m i . i s _ a v a i l a b l e   =   T R U E  
                                         A N D   m i . i s _ a r c h i v e d   =   F A L S E  
                                         A N D   (  
                                                 l o w e r ( m i . n a m e _ e n )   L I K E   ' % '   | |   v _ q u e r y _ f i l t e r   | |   ' % '  
                                                 O R   l o w e r ( m i . n a m e _ s w )   L I K E   ' % '   | |   v _ q u e r y _ f i l t e r   | |   ' % '  
                                         )  
                             )  
                     )  
         ) ,  
         f i l t e r e d   A S   (  
                 S E L E C T  
                         e . * ,  
                         C A S E   W H E N   v _ s e r v i c e   =   ' D E L I V E R Y '   A N D   N O T   e . c a n _ d e l i v e r   T H E N   ' F A R T H E R _ A W A Y '   E L S E   ' P R I M A R Y '   E N D   A S   r e s u l t _ g r o u p ,  
                         C A S E   W H E N   v _ s e r v i c e   =   ' D E L I V E R Y '   A N D   N O T   e . c a n _ d e l i v e r   T H E N   1   E L S E   0   E N D   A S   g r o u p _ r a n k ,  
                         (  
                                 ( 6 0 . 0   /   ( 1 . 0   +   C O A L E S C E ( e . d i s t a n c e _ m ,   5 0 0 0 ) : : N U M E R I C   /   2 5 0 0 . 0 ) )  
                                 +   (  
                                         C A S E  
                                                 W H E N   e . r e v i e w s _ c o u n t   > =   3   A N D   e . r a t i n g   I S   N O T   N U L L  
                                                 T H E N   ( ( e . r a t i n g   -   1 . 0 )   /   4 . 0 )   *   1 8 . 0  
                                                 E L S E   1 0 . 0  
                                         E N D  
                                 )  
                                 +   ( ( ( 1 0 0 . 0   -   L E A S T ( 1 0 0 . 0 ,   G R E A T E S T ( 0 . 0 ,   e . l a t e _ r e a d y _ r a t e _ p c t ) ) )   /   1 0 0 . 0 )   *   7 . 0 )  
                                 +   (  
                                         C A S E   e . h e a l t h _ l e v e l  
                                                 W H E N   ' G O O D '   T H E N   5 . 0  
                                                 W H E N   ' I N S U F F I C I E N T _ D A T A '   T H E N   3 . 0  
                                                 W H E N   ' W A T C H '   T H E N   1 . 0  
                                                 E L S E   0 . 0  
                                         E N D  
                                 )  
                                 +   ( C A S E   W H E N   e . k i t c h e n _ v e r i f i e d   T H E N   3 . 0   E L S E   0 . 0   E N D )  
                         ) : : N U M E R I C   A S   b a s e _ s c o r e  
                 F R O M   e v a l u a t e d   e  
                 W H E R E   ( N O T   v _ o p e n _ n o w _ o n l y   O R   e . o p e n _ n o w   =   T R U E )  
                     A N D   N O T   E X I S T S   ( S E L E C T   1   F R O M   p u b l i c . _ p a u s e d _ z o n e _ f o r _ p o i n t ( e . b r a n c h _ l a t ,   e . b r a n c h _ l n g ,   ' R E S T A U R A N T S _ I N _ A R E A ' ) )  
         ) ,  
         b a s e _ r a n k e d   A S   (  
                 S E L E C T  
                         f . * ,  
                         R O W _ N U M B E R ( )   O V E R   (  
                                 P A R T I T I O N   B Y   f . g r o u p _ r a n k ,   f . o p e n _ n o w  
                                 O R D E R   B Y  
                                         C A S E   W H E N   v _ s o r t   =   ' R E C O M M E N D E D '   T H E N   f . b a s e _ s c o r e   E N D   D E S C   N U L L S   L A S T ,  
                                         C A S E   W H E N   v _ s o r t   =   ' N E A R E S T '   T H E N   C O A L E S C E ( f . d i s t a n c e _ m ,   9 9 9 9 9 9 9 9 9 )   E N D   A S C ,  
                                         C A S E   W H E N   v _ s o r t   =   ' F A S T E S T '   T H E N   f . b a s e _ e t a _ m i n   E N D   A S C ,  
                                         C A S E   W H E N   v _ s o r t   =   ' C H E A P E S T '   T H E N   C O A L E S C E ( f . m i n _ p r i c e _ t z s ,   9 9 9 9 9 9 9 9 9 )   E N D   A S C ,  
                                         C A S E   W H E N   v _ s o r t   =   ' T O P _ R A T E D '   T H E N   ( C A S E   W H E N   f . r e v i e w s _ c o u n t   > =   3   T H E N   0   E L S E   1   E N D )   E N D   A S C ,  
                                         C A S E   W H E N   v _ s o r t   =   ' T O P _ R A T E D '   T H E N   C O A L E S C E ( f . r a t i n g ,   0 )   E N D   D E S C ,  
                                         C A S E   W H E N   v _ s o r t   =   ' T O P _ R A T E D '   T H E N   f . r e v i e w s _ c o u n t   E N D   D E S C ,  
                                         C O A L E S C E ( f . d i s t a n c e _ m ,   9 9 9 9 9 9 9 9 9 )   A S C ,  
                                         f . b r a n c h _ i d   A S C  
                         )   A S   b a s e _ p o s ,  
                         R O W _ N U M B E R ( )   O V E R   (  
                                 P A R T I T I O N   B Y   f . g r o u p _ r a n k ,   f . o p e n _ n o w  
                                 O R D E R   B Y  
                                         ( f . b a s e _ s c o r e   +   C A S E   W H E N   f . b o o s t _ e l i g i b l e   T H E N   8 . 0   E L S E   0 . 0   E N D )   D E S C ,  
                                         C O A L E S C E ( f . d i s t a n c e _ m ,   9 9 9 9 9 9 9 9 9 )   A S C ,  
                                         f . b r a n c h _ i d   A S C  
                         )   A S   b o o s t e d _ p o s  
                 F R O M   f i l t e r e d   f  
         ) ,  
         f i n a l _ o r d e r e d   A S   (  
                 S E L E C T  
                         b r . * ,  
                         R O W _ N U M B E R ( )   O V E R   (  
                                 O R D E R   B Y  
                                         b r . g r o u p _ r a n k   A S C ,  
                                         b r . o p e n _ n o w   D E S C ,  
                                         C A S E  
                                                 W H E N   v _ s o r t   =   ' R E C O M M E N D E D '   T H E N  
                                                         C A S E  
                                                                 W H E N   b r . b o o s t _ e l i g i b l e   A N D   b r . b a s e _ p o s   >   3   T H E N   G R E A T E S T ( 3 ,   b r . b o o s t e d _ p o s )  
                                                                 E L S E   b r . b a s e _ p o s  
                                                         E N D  
                                                 E L S E   b r . b a s e _ p o s  
                                         E N D   A S C ,  
                                         b r . b a s e _ p o s   A S C ,  
                                         b r . b r a n c h _ i d   A S C  
                         ) : : I N T E G E R   A S   f i n a l _ r a n k  
                 F R O M   b a s e _ r a n k e d   b r  
         ) ,  
         p a g e d   A S   (  
                 S E L E C T  
                         f o . * ,  
                         ( C O U N T ( * )   O V E R   ( ) ) : : I N T E G E R   A S   t o t a l _ m a t c h e d  
                 F R O M   f i n a l _ o r d e r e d   f o  
                 O R D E R   B Y   f o . f i n a l _ r a n k   A S C  
                 L I M I T   v _ l i m i t  
                 O F F S E T   v _ o f f s e t  
         )  
         S E L E C T  
                 p . b r a n c h _ i d ,  
                 p . r e s t a u r a n t _ i d ,  
                 p . r e s t a u r a n t _ n a m e ,  
                 p . s l u g ,  
                 p . c u i s i n e ,  
                 p . c o v e r _ i m a g e _ u r l ,  
                 p . c o v e r _ c a r d _ u r l ,  
                 p . l o g o _ u r l ,  
                 p . a r e a _ l a b e l ,  
                 p . b r a n c h _ n a m e ,  
                 p . b r a n c h _ l a t ,  
                 p . b r a n c h _ l n g ,  
                 p . d i s t a n c e _ m ,  
                 p . c a n _ d e l i v e r ,  
                 p . d e l i v e r y _ f e e _ f r o m _ t z s ,  
                 p . b a s e _ e t a _ m i n   A S   e t a _ m i n ,  
                 ( p . b a s e _ e t a _ m i n   +   1 0 ) : : I N T E G E R   A S   e t a _ m a x ,  
                 p . o p e n _ n o w ,  
                 - -   C o m p u t e   n e x t _ o p e n _ a t   s t r i c t l y   f o r   t h e   < =   v _ l i m i t   p a g e d   r o w s   w h e n   c l o s e d  
                 C A S E  
                         W H E N   N O T   p . o p e n _ n o w   T H E N   p u b l i c . g e t _ b r a n c h _ n e x t _ o p e n _ a t ( p . b r a n c h _ i d ,   v _ n o w ,   v _ s e r v i c e )  
                         E L S E   N U L L  
                 E N D   A S   n e x t _ o p e n _ a t ,  
                 p . o p e r a t i o n a l _ m o d e ,  
                 p . i s _ p a u s e d ,  
                 p . i s _ b u s y ,  
                 p . m i n _ p r i c e _ t z s ,  
                 p . r a t i n g ,  
                 p . r e v i e w s _ c o u n t ,  
                 p . i s _ n e w ,  
                 p . k i t c h e n _ v e r i f i e d ,  
                 p . h e a l t h _ l e v e l ,  
                 p . p i c k u p _ e n a b l e d ,  
                 p . d e l i v e r y _ e n a b l e d ,  
                 p . d i n e _ i n _ e n a b l e d ,  
                 p . r e s u l t _ g r o u p ,  
                 p . f i n a l _ r a n k   A S   r a n k _ p o s i t i o n ,  
                 C A S E  
                         W H E N   ( v _ o f f s e t   +   v _ l i m i t )   <   p . t o t a l _ m a t c h e d   T H E N   ( v _ o f f s e t   +   v _ l i m i t ) : : T E X T  
                         E L S E   N U L L  
                 E N D   A S   n e x t _ c u r s o r  
         F R O M   p a g e d   p  
         O R D E R   B Y   p . f i n a l _ r a n k   A S C ;  
 E N D ;  
 $ $ ;  
 

��- -   L a t e s t   d e f i n i t i o n   o f   g e t _ h o m e _ f e e d  
 - -   F i l e :   s u p a b a s e / m i g r a t i o n s / 2 0 2 6 1 2 1 2 0 0 0 0 0 6 _ p 1 _ 2 _ h o m e _ p o p u l a r _ d i s h _ s c a r c i t y _ t r u s t . s q l   ( l i n e s   9 - 2 7 0 )  
  
 C R E A T E   O R   R E P L A C E   F U N C T I O N   p u b l i c . g e t _ h o m e _ f e e d (  
         p _ l a t           D O U B L E   P R E C I S I O N   D E F A U L T   N U L L ,  
         p _ l n g           D O U B L E   P R E C I S I O N   D E F A U L T   N U L L ,  
         p _ s e r v i c e   T E X T   D E F A U L T   ' D E L I V E R Y '  
 )  
 R E T U R N S   J S O N B  
 L A N G U A G E   p l p g s q l  
 S T A B L E  
 S E C U R I T Y   D E F I N E R  
 S E T   s e a r c h _ p a t h   =   p u b l i c ,   p g _ t e m p  
 A S   $ $  
 D E C L A R E  
         v _ n o w   T I M E S T A M P T Z   : =   c l o c k _ t i m e s t a m p ( ) ;  
         v _ d a r _ d a y _ s t a r t   T I M E S T A M P T Z   : =   d a t e _ t r u n c ( ' d a y ' ,   v _ n o w   A T   T I M E   Z O N E   ' A f r i c a / D a r _ e s _ S a l a a m ' )   A T   T I M E   Z O N E   ' A f r i c a / D a r _ e s _ S a l a a m ' ;  
         v _ d a r _ d a y _ e n d   T I M E S T A M P T Z   : =   v _ d a r _ d a y _ s t a r t   +   I N T E R V A L   ' 1   d a y ' ;  
         v _ s e r v i c e   T E X T   : =   C A S E   u p p e r ( t r i m ( C O A L E S C E ( p _ s e r v i c e ,   ' D E L I V E R Y ' ) ) )  
                 W H E N   ' P I C K U P '       T H E N   ' P I C K U P '  
                 W H E N   ' T A K E A W A Y '   T H E N   ' P I C K U P '  
                 E L S E   ' D E L I V E R Y '  
         E N D ;  
         v _ r e s t a u r a n t s   J S O N B   : =   ' [ ] ' : : j s o n b ;  
         v _ f a r t h e r _ a w a y   J S O N B   : =   ' [ ] ' : : j s o n b ;  
         v _ n e w _ n e a r _ y o u   J S O N B   : =   ' [ ] ' : : j s o n b ;  
         v _ p o p u l a r _ d i s h e s   J S O N B   : =   ' [ ] ' : : j s o n b ;  
         v _ n e x t _ c u r s o r   T E X T   : =   N U L L ;  
 B E G I N  
         W I T H   f e e d _ p o o l   A S   M A T E R I A L I Z E D   (  
                 S E L E C T   *  
                 F R O M   p u b l i c . g e t _ d i s c o v e r y _ f e e d ( p _ l a t ,   p _ l n g ,   v _ s e r v i c e ,   ' R E C O M M E N D E D ' ,   ' { } ' : : j s o n b ,   N U L L ,   5 0 )  
         ) ,  
         f e e d _ p a g e   A S   (  
                 S E L E C T   *  
                 F R O M   f e e d _ p o o l  
                 W H E R E   r a n k _ p o s i t i o n   < =   2 0  
         ) ,  
         o p e n _ s e r v i c e a b l e _ p o o l   A S   M A T E R I A L I Z E D   (  
                 S E L E C T   *  
                 F R O M   f e e d _ p o o l   f  
                 W H E R E   f . o p e n _ n o w   =   T R U E  
                     A N D   ( v _ s e r v i c e   =   ' P I C K U P '   O R   f . c a n _ d e l i v e r   =   T R U E )  
         ) ,  
         n e w _ d e d u p   A S   (  
                 S E L E C T   D I S T I N C T   O N   ( o s p . r e s t a u r a n t _ i d )  
                         o s p . *  
                 F R O M   o p e n _ s e r v i c e a b l e _ p o o l   o s p  
                 W H E R E   o s p . i s _ n e w   =   T R U E  
                 O R D E R   B Y   o s p . r e s t a u r a n t _ i d ,   C O A L E S C E ( o s p . d i s t a n c e _ m ,   9 9 9 9 9 9 9 9 9 )   A S C  
         ) ,  
         n e w _ t o p 8   A S   (  
                 S E L E C T   *  
                 F R O M   n e w _ d e d u p  
                 O R D E R   B Y   C O A L E S C E ( d i s t a n c e _ m ,   9 9 9 9 9 9 9 9 9 )   A S C ,   b r a n c h _ i d   A S C  
                 L I M I T   8  
         ) ,  
         d i s h _ o r d e r s _ 1 4 d   A S   M A T E R I A L I Z E D   (  
                 S E L E C T  
                         o i . m e n u _ i t e m _ i d ,  
                         o . b r a n c h _ i d ,  
                         S U M ( o i . q u a n t i t y ) : : I N T E G E R   A S   o r d e r s _ 1 4 d  
                 F R O M   p u b l i c . o r d e r _ i t e m s   o i  
                 J O I N   p u b l i c . o r d e r s   o   O N   o . i d   =   o i . o r d e r _ i d  
                 W H E R E   o . b r a n c h _ i d   I N   ( S E L E C T   o s p . b r a n c h _ i d   F R O M   o p e n _ s e r v i c e a b l e _ p o o l   o s p )  
                     A N D   o . s t a t u s   < >   ' C A N C E L L E D ' : : p u b l i c . o r d e r _ s t a t u s _ e n u m  
                     A N D   o . c r e a t e d _ a t   > =   ( v _ n o w   -   I N T E R V A L   ' 1 4   d a y s ' )  
                     A N D   o i . m e n u _ i t e m _ i d   I S   N O T   N U L L  
                 G R O U P   B Y   o i . m e n u _ i t e m _ i d ,   o . b r a n c h _ i d  
         ) ,  
         d i s h _ s o l d _ t o d a y   A S   M A T E R I A L I Z E D   (  
                 S E L E C T  
                         o i . m e n u _ i t e m _ i d ,  
                         o . b r a n c h _ i d ,  
                         C O A L E S C E ( S U M ( o i . q u a n t i t y ) ,   0 ) : : I N T E G E R   A S   s o l d _ t o d a y  
                 F R O M   p u b l i c . o r d e r _ i t e m s   o i  
                 J O I N   p u b l i c . o r d e r s   o   O N   o . i d   =   o i . o r d e r _ i d  
                 W H E R E   o . b r a n c h _ i d   I N   ( S E L E C T   o s p . b r a n c h _ i d   F R O M   o p e n _ s e r v i c e a b l e _ p o o l   o s p )  
                     A N D   o . c r e a t e d _ a t   > =   v _ d a r _ d a y _ s t a r t  
                     A N D   o . c r e a t e d _ a t   <   v _ d a r _ d a y _ e n d  
                     A N D   o . s t a t u s   < >   ' C A N C E L L E D ' : : p u b l i c . o r d e r _ s t a t u s _ e n u m  
                     A N D   (  
                             o . p a y m e n t _ s t a t u s   =   ' S U C C E S S ' : : p u b l i c . p a y m e n t _ s t a t u s _ e n u m  
                             O R   o . c r e a t e d _ a t   >   ( v _ n o w   -   I N T E R V A L   ' 1 5   m i n u t e s ' )  
                     )  
                     A N D   o i . m e n u _ i t e m _ i d   I S   N O T   N U L L  
                 G R O U P   B Y   o i . m e n u _ i t e m _ i d ,   o . b r a n c h _ i d  
         ) ,  
         e l i g i b l e _ d i s h e s   A S   (  
                 S E L E C T   D I S T I N C T   O N   ( m i . i d )  
                         m i . i d   A S   m e n u _ i t e m _ i d ,  
                         m i . n a m e _ e n ,  
                         m i . n a m e _ s w ,  
                         m i . d e s c r i p t i o n _ e n ,  
                         m i . d e s c r i p t i o n _ s w ,  
                         m i . p h o t o _ u r l ,  
                         m i . p h o t o _ c a r d _ u r l ,  
                         C O A L E S C E ( b m i . p r i c e _ t z s ,   m i . p r i c e _ t z s ) : : I N T E G E R   A S   p r i c e _ t z s ,  
                         o s p . r e s t a u r a n t _ i d ,  
                         o s p . r e s t a u r a n t _ n a m e ,  
                         o s p . b r a n c h _ i d ,  
                         o s p . a r e a _ l a b e l ,  
                         o s p . c u i s i n e ,  
                         o s p . d i s t a n c e _ m ,  
                         o s p . e t a _ m i n ,  
                         o s p . e t a _ m a x ,  
                         o s p . d e l i v e r y _ f e e _ f r o m _ t z s ,  
                         o s p . r a t i n g   A S   r e s t a u r a n t _ r a t i n g ,  
                         o s p . r e v i e w s _ c o u n t   A S   r e s t a u r a n t _ r e v i e w s _ c o u n t ,  
                         o s p . k i t c h e n _ v e r i f i e d ,  
                         C O A L E S C E ( d 1 4 . o r d e r s _ 1 4 d ,   0 ) : : I N T E G E R   A S   o r d e r s _ 1 4 d ,  
                         C A S E  
                                 W H E N   b m i . d a i l y _ l i m i t   I S   N U L L   T H E N   N U L L : : I N T E G E R  
                                 W H E N   G R E A T E S T ( b m i . d a i l y _ l i m i t   -   C O A L E S C E ( d s t . s o l d _ t o d a y ,   0 ) ,   0 )   < =   3  
                                         T H E N   G R E A T E S T ( b m i . d a i l y _ l i m i t   -   C O A L E S C E ( d s t . s o l d _ t o d a y ,   0 ) ,   0 ) : : I N T E G E R  
                                 E L S E   N U L L : : I N T E G E R  
                         E N D   A S   r e m a i n i n g _ t o d a y ,  
                         (  
                                 b m i . d a i l y _ l i m i t   I S   N O T   N U L L  
                                 A N D   G R E A T E S T ( b m i . d a i l y _ l i m i t   -   C O A L E S C E ( d s t . s o l d _ t o d a y ,   0 ) ,   0 )   =   0  
                         )   A S   i s _ s o l d _ o u t _ t o d a y ,  
                         N U L L I F (  
                                 G R E A T E S T (  
                                         C O A L E S C E ( r b . p r i c e s _ c o n f i r m e d _ a t ,   ' 1 9 7 0 - 0 1 - 0 1 ' : : t i m e s t a m p t z ) ,  
                                         C O A L E S C E ( b m i . l a s t _ p r i c e _ v e r i f i e d _ a t ,   ' 1 9 7 0 - 0 1 - 0 1 ' : : t i m e s t a m p t z ) ,  
                                         C O A L E S C E ( m i . l a s t _ p r i c e _ v e r i f i e d _ a t ,   ' 1 9 7 0 - 0 1 - 0 1 ' : : t i m e s t a m p t z )  
                                 ) ,  
                                 ' 1 9 7 0 - 0 1 - 0 1 ' : : t i m e s t a m p t z  
                         )   A S   p r i c e _ v e r i f i e d _ a t ,  
                         (  
                                 N U L L I F (  
                                         G R E A T E S T (  
                                                 C O A L E S C E ( r b . p r i c e s _ c o n f i r m e d _ a t ,   ' 1 9 7 0 - 0 1 - 0 1 ' : : t i m e s t a m p t z ) ,  
                                                 C O A L E S C E ( b m i . l a s t _ p r i c e _ v e r i f i e d _ a t ,   ' 1 9 7 0 - 0 1 - 0 1 ' : : t i m e s t a m p t z ) ,  
                                                 C O A L E S C E ( m i . l a s t _ p r i c e _ v e r i f i e d _ a t ,   ' 1 9 7 0 - 0 1 - 0 1 ' : : t i m e s t a m p t z )  
                                         ) ,  
                                         ' 1 9 7 0 - 0 1 - 0 1 ' : : t i m e s t a m p t z  
                                 )   > =   ( v _ n o w   -   I N T E R V A L   ' 1 4   d a y s ' )  
                         )   A S   i s _ p r i c e _ v e r i f i e d ,  
                         C A S E  
                                 W H E N   C O A L E S C E ( d r a . v e r i f i e d _ r a t i n g _ c o u n t ,   0 )   > =   3   T H E N   R O U N D ( d r a . a v e r a g e _ r a t i n g ,   1 )  
                                 E L S E   o s p . r a t i n g  
                         E N D   A S   d i s h _ r a t i n g ,  
                         (  
                                 ( L E A S T ( 4 0 . 0 ,   L N ( 1 . 0   +   C O A L E S C E ( d 1 4 . o r d e r s _ 1 4 d ,   0 ) : : N U M E R I C )   *   1 4 . 0 ) )  
                                 +   (  
                                         C A S E  
                                                 W H E N   C O A L E S C E ( d r a . v e r i f i e d _ r a t i n g _ c o u n t ,   0 )   > =   3   T H E N   ( d r a . a v e r a g e _ r a t i n g   /   5 . 0 )   *   2 5 . 0  
                                                 W H E N   o s p . r a t i n g   I S   N O T   N U L L   T H E N   ( o s p . r a t i n g   /   5 . 0 )   *   2 2 . 0  
                                                 E L S E   1 4 . 0  
                                         E N D  
                                 )  
                                 +   ( 3 5 . 0   /   ( 1 . 0   +   C O A L E S C E ( o s p . d i s t a n c e _ m ,   4 0 0 0 ) : : N U M E R I C   /   2 5 0 0 . 0 ) )  
                         ) : : N U M E R I C   A S   d i s h _ s c o r e  
                 F R O M   o p e n _ s e r v i c e a b l e _ p o o l   o s p  
                 J O I N   p u b l i c . r e s t a u r a n t _ b r a n c h e s   r b   O N   r b . i d   =   o s p . b r a n c h _ i d  
                 J O I N   p u b l i c . m e n u _ i t e m s   m i   O N   m i . r e s t a u r a n t _ i d   =   o s p . r e s t a u r a n t _ i d  
                 L E F T   J O I N   p u b l i c . b r a n c h _ m e n u _ i t e m s   b m i  
                               O N   b m i . b r a n c h _ i d   =   o s p . b r a n c h _ i d  
                             A N D   b m i . m e n u _ i t e m _ i d   =   m i . i d  
                 L E F T   J O I N   d i s h _ o r d e r s _ 1 4 d   d 1 4  
                               O N   d 1 4 . m e n u _ i t e m _ i d   =   m i . i d  
                             A N D   d 1 4 . b r a n c h _ i d   =   o s p . b r a n c h _ i d  
                 L E F T   J O I N   d i s h _ s o l d _ t o d a y   d s t  
                               O N   d s t . m e n u _ i t e m _ i d   =   m i . i d  
                             A N D   d s t . b r a n c h _ i d   =   o s p . b r a n c h _ i d  
                 L E F T   J O I N   p u b l i c . d i s h _ r a t i n g _ a g g r e g a t e s   d r a  
                               O N   d r a . m e n u _ i t e m _ i d   =   m i . i d  
                 W H E R E   m i . i s _ a v a i l a b l e   =   T R U E  
                     A N D   m i . i s _ a r c h i v e d   =   F A L S E  
                     A N D   C O A L E S C E ( m i . s t o c k _ s t a t u s : : T E X T ,   ' I N _ S T O C K ' )   < >   ' O U T _ O F _ S T O C K '  
                     A N D   ( m i . u n a v a i l a b l e _ u n t i l   I S   N U L L   O R   m i . u n a v a i l a b l e _ u n t i l   < =   v _ n o w )  
                     A N D   C O A L E S C E ( b m i . i s _ a v a i l a b l e ,   T R U E )   =   T R U E  
                     A N D   C O A L E S C E ( b m i . s t o c k _ s t a t u s ,   ' I N _ S T O C K ' )   < >   ' O U T _ O F _ S T O C K '  
                     A N D   C O A L E S C E ( b m i . o p e r a t i o n a l _ s t a t u s : : T E X T ,   ' I N _ S T O C K ' )   < >   ' O U T _ O F _ S T O C K '  
                     A N D   ( b m i . u n a v a i l a b l e _ u n t i l   I S   N U L L   O R   b m i . u n a v a i l a b l e _ u n t i l   < =   v _ n o w )  
                     A N D   ( b m i . d a i l y _ l i m i t   I S   N U L L   O R   G R E A T E S T ( b m i . d a i l y _ l i m i t   -   C O A L E S C E ( d s t . s o l d _ t o d a y ,   0 ) ,   0 )   >   0 )  
                     A N D   C O A L E S C E ( b m i . p r i c e _ t z s ,   m i . p r i c e _ t z s )   >   0  
                 O R D E R   B Y   m i . i d ,   C O A L E S C E ( o s p . d i s t a n c e _ m ,   9 9 9 9 9 9 9 9 9 )   A S C  
         ) ,  
         c a p p e d _ p e r _ r e s t a u r a n t   A S   (  
                 S E L E C T  
                         e d . * ,  
                         R O W _ N U M B E R ( )   O V E R   (  
                                 P A R T I T I O N   B Y   e d . r e s t a u r a n t _ i d  
                                 O R D E R   B Y   e d . d i s h _ s c o r e   D E S C ,   e d . o r d e r s _ 1 4 d   D E S C ,   e d . m e n u _ i t e m _ i d   A S C  
                         )   A S   p e r _ r e s t _ r a n k  
                 F R O M   e l i g i b l e _ d i s h e s   e d  
         ) ,  
         t o p _ d i s h e s   A S   (  
                 S E L E C T   *  
                 F R O M   c a p p e d _ p e r _ r e s t a u r a n t  
                 W H E R E   p e r _ r e s t _ r a n k   < =   2  
                 O R D E R   B Y   d i s h _ s c o r e   D E S C ,   o r d e r s _ 1 4 d   D E S C ,   C O A L E S C E ( d i s t a n c e _ m ,   9 9 9 9 9 9 9 9 9 )   A S C ,   m e n u _ i t e m _ i d   A S C  
                 L I M I T   1 0  
         )  
         S E L E C T  
                 C O A L E S C E (  
                         ( S E L E C T   j s o n b _ a g g ( r o w _ t o _ j s o n ( f p ) : : j s o n b   O R D E R   B Y   f p . r a n k _ p o s i t i o n )  
                           F R O M   f e e d _ p a g e   f p  
                           W H E R E   f p . r e s u l t _ g r o u p   =   ' P R I M A R Y ' ) ,  
                         ' [ ] ' : : j s o n b  
                 ) ,  
                 C O A L E S C E (  
                         ( S E L E C T   j s o n b _ a g g ( r o w _ t o _ j s o n ( f p ) : : j s o n b   O R D E R   B Y   f p . r a n k _ p o s i t i o n )  
                           F R O M   f e e d _ p a g e   f p  
                           W H E R E   f p . r e s u l t _ g r o u p   =   ' F A R T H E R _ A W A Y ' ) ,  
                         ' [ ] ' : : j s o n b  
                 ) ,  
                 C O A L E S C E (  
                         ( S E L E C T   j s o n b _ a g g ( r o w _ t o _ j s o n ( n t ) : : j s o n b   O R D E R   B Y   C O A L E S C E ( n t . d i s t a n c e _ m ,   9 9 9 9 9 9 9 9 9 )   A S C ,   n t . b r a n c h _ i d   A S C )  
                           F R O M   n e w _ t o p 8   n t ) ,  
                         ' [ ] ' : : j s o n b  
                 ) ,  
                 C O A L E S C E (  
                         ( S E L E C T   j s o n b _ a g g (  
                                 j s o n b _ b u i l d _ o b j e c t (  
                                         ' m e n u _ i t e m _ i d ' ,   t d . m e n u _ i t e m _ i d ,  
                                         ' n a m e _ e n ' ,   t d . n a m e _ e n ,  
                                         ' n a m e _ s w ' ,   t d . n a m e _ s w ,  
                                         ' d e s c r i p t i o n _ e n ' ,   t d . d e s c r i p t i o n _ e n ,  
                                         ' d e s c r i p t i o n _ s w ' ,   t d . d e s c r i p t i o n _ s w ,  
                                         ' p h o t o _ u r l ' ,   t d . p h o t o _ u r l ,  
                                         ' p h o t o _ c a r d _ u r l ' ,   t d . p h o t o _ c a r d _ u r l ,  
                                         ' p r i c e _ t z s ' ,   t d . p r i c e _ t z s ,  
                                         ' r e s t a u r a n t _ i d ' ,   t d . r e s t a u r a n t _ i d ,  
                                         ' r e s t a u r a n t _ n a m e ' ,   t d . r e s t a u r a n t _ n a m e ,  
                                         ' b r a n c h _ i d ' ,   t d . b r a n c h _ i d ,  
                                         ' a r e a _ l a b e l ' ,   t d . a r e a _ l a b e l ,  
                                         ' c u i s i n e ' ,   t d . c u i s i n e ,  
                                         ' d i s t a n c e _ m ' ,   t d . d i s t a n c e _ m ,  
                                         ' e t a _ m i n ' ,   t d . e t a _ m i n ,  
                                         ' e t a _ m a x ' ,   t d . e t a _ m a x ,  
                                         ' d e l i v e r y _ f e e _ f r o m _ t z s ' ,   t d . d e l i v e r y _ f e e _ f r o m _ t z s ,  
                                         ' r a t i n g ' ,   t d . d i s h _ r a t i n g ,  
                                         ' r e s t a u r a n t _ r a t i n g ' ,   t d . r e s t a u r a n t _ r a t i n g ,  
                                         ' r e s t a u r a n t _ r e v i e w s _ c o u n t ' ,   t d . r e s t a u r a n t _ r e v i e w s _ c o u n t ,  
                                         ' k i t c h e n _ v e r i f i e d ' ,   t d . k i t c h e n _ v e r i f i e d ,  
                                         ' o r d e r s _ 1 4 d ' ,   t d . o r d e r s _ 1 4 d ,  
                                         ' r e m a i n i n g _ t o d a y ' ,   t d . r e m a i n i n g _ t o d a y ,  
                                         ' i s _ s o l d _ o u t _ t o d a y ' ,   t d . i s _ s o l d _ o u t _ t o d a y ,  
                                         ' p r i c e _ v e r i f i e d _ a t ' ,   t d . p r i c e _ v e r i f i e d _ a t ,  
                                         ' i s _ p r i c e _ v e r i f i e d ' ,   t d . i s _ p r i c e _ v e r i f i e d  
                                 )  
                                 O R D E R   B Y   t d . d i s h _ s c o r e   D E S C ,   t d . o r d e r s _ 1 4 d   D E S C ,   t d . m e n u _ i t e m _ i d   A S C  
                           )   F R O M   t o p _ d i s h e s   t d ) ,  
                         ' [ ] ' : : j s o n b  
                 ) ,  
                 C A S E  
                         W H E N   ( S E L E C T   C O U N T ( * )   F R O M   f e e d _ p o o l )   >   2 0   T H E N   ' 2 0 '  
                         E L S E   N U L L  
                 E N D  
         I N T O   v _ r e s t a u r a n t s ,   v _ f a r t h e r _ a w a y ,   v _ n e w _ n e a r _ y o u ,   v _ p o p u l a r _ d i s h e s ,   v _ n e x t _ c u r s o r ;  
  
         R E T U R N   j s o n b _ b u i l d _ o b j e c t (  
                 ' s e r v i c e ' ,   v _ s e r v i c e ,  
                 ' n e w _ n e a r _ y o u ' ,   v _ n e w _ n e a r _ y o u ,  
                 ' p o p u l a r _ d i s h e s ' ,   v _ p o p u l a r _ d i s h e s ,  
                 ' r e s t a u r a n t s ' ,   v _ r e s t a u r a n t s ,  
                 ' f a r t h e r _ a w a y ' ,   v _ f a r t h e r _ a w a y ,  
                 ' n e x t _ c u r s o r ' ,   v _ n e x t _ c u r s o r ,  
                 ' g e n e r a t e d _ a t ' ,   v _ n o w  
         ) ;  
 E N D ;  
 $ $ ;  
 
CREATE OR REPLACE FUNCTION public.get_discovery_feed(
    p_lat     DOUBLE PRECISION DEFAULT NULL,
    p_lng     DOUBLE PRECISION DEFAULT NULL,
    p_service TEXT DEFAULT 'DELIVERY',
    p_sort    TEXT DEFAULT 'RECOMMENDED',
    p_filters JSONB DEFAULT '{}'::jsonb,
    p_cursor  TEXT DEFAULT NULL,
    p_limit   INTEGER DEFAULT 20
)
RETURNS TABLE (
    branch_id              UUID,
    restaurant_id          VARCHAR(80),
    restaurant_name        TEXT,
    slug                   TEXT,
    cuisine                TEXT,
    cover_image_url        TEXT,
    cover_card_url         TEXT,
    logo_url               TEXT,
    area_label             TEXT,
    branch_name            TEXT,
    branch_lat             DOUBLE PRECISION,
    branch_lng             DOUBLE PRECISION,
    distance_m             INTEGER,
    can_deliver            BOOLEAN,
    delivery_fee_from_tzs  INTEGER,
    eta_min                INTEGER,
    eta_max                INTEGER,
    open_now               BOOLEAN,
    next_open_at           TIMESTAMPTZ,
    operational_mode       TEXT,
    is_paused              BOOLEAN,
    is_busy                BOOLEAN,
    min_price_tzs          INTEGER,
    rating                 NUMERIC(3,1),
    reviews_count          INTEGER,
    is_new                 BOOLEAN,
    kitchen_verified       BOOLEAN,
    health_level           TEXT,
    pickup_enabled         BOOLEAN,
    delivery_enabled       BOOLEAN,
    dine_in_enabled        BOOLEAN,
    result_group           TEXT,
    rank_position          INTEGER,
    next_cursor            TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_service TEXT := CASE upper(trim(COALESCE(p_service, p_filters->>'service', 'DELIVERY')))
        WHEN 'PICKUP'   THEN 'PICKUP'
        WHEN 'TAKEAWAY' THEN 'PICKUP'
        ELSE 'DELIVERY'
    END;
    v_service_enum public.branch_service_type_enum;
    v_sort TEXT := CASE upper(trim(COALESCE(p_sort, 'RECOMMENDED')))
        WHEN 'NEAREST'       THEN 'NEAREST'
        WHEN 'FASTEST'       THEN 'FASTEST'
        WHEN 'CHEAPEST'      THEN 'CHEAPEST'
        WHEN 'PRICE_LOW'     THEN 'CHEAPEST'
        WHEN 'TOP_RATED'     THEN 'TOP_RATED'
        WHEN 'HIGHEST_RATED' THEN 'TOP_RATED'
        ELSE 'RECOMMENDED'
    END;
    v_filters JSONB := COALESCE(p_filters, '{}'::jsonb);
    v_limit INTEGER := GREATEST(1, LEAST(COALESCE(p_limit, 20), 60));
    v_offset INTEGER := 0;
    v_max_price INTEGER := NULL;
    v_max_dist_m INTEGER := NULL;
    v_open_now_only BOOLEAN := FALSE;
    v_verified_kitchen_only BOOLEAN := FALSE;
    v_cuisine_filter TEXT := NULL;
    v_query_filter TEXT := NULL;
    v_ward_filter TEXT := NULL;
    v_has_offer_only BOOLEAN := FALSE;
    v_promotions_enabled BOOLEAN := TRUE;
    v_viewer_id UUID := auth.uid();
    v_box_radius_m DOUBLE PRECISION := 40000.0;
    v_lat_delta DOUBLE PRECISION := NULL;
    v_lng_delta DOUBLE PRECISION := NULL;
    v_free_days INTEGER := 30;
    v_day_start TIMESTAMPTZ;
    v_day_end TIMESTAMPTZ;
    v_local_ts TIMESTAMP;
    v_dow SMALLINT;
    v_yesterday_dow SMALLINT;
    v_clock TIME;
BEGIN
    v_service_enum := CASE WHEN v_service = 'PICKUP'
        THEN 'PICKUP'::public.branch_service_type_enum
        ELSE 'RESTAURANT_DELIVERY'::public.branch_service_type_enum
    END;

    IF p_cursor IS NOT NULL AND trim(p_cursor) ~ '^[0-9]+$' THEN
        v_offset := LEAST(trim(p_cursor)::INTEGER, 10000);
    END IF;

    IF NULLIF(trim(COALESCE(v_filters->>'max_price_tzs', '')), '') IS NOT NULL THEN
        v_max_price := (v_filters->>'max_price_tzs')::INTEGER;
    END IF;
    IF NULLIF(trim(COALESCE(v_filters->>'max_distance_m', '')), '') IS NOT NULL THEN
        v_max_dist_m := (v_filters->>'max_distance_m')::INTEGER;
    ELSIF NULLIF(trim(COALESCE(v_filters->>'max_distance_km', '')), '') IS NOT NULL THEN
        v_max_dist_m := ROUND(((v_filters->>'max_distance_km')::NUMERIC) * 1000.0)::INTEGER;
    END IF;
    v_open_now_only := COALESCE((v_filters->>'open_now')::BOOLEAN, FALSE);
    v_verified_kitchen_only := COALESCE((v_filters->>'verified_kitchen')::BOOLEAN, FALSE);
    v_cuisine_filter := NULLIF(lower(trim(COALESCE(v_filters->>'cuisine', v_filters->>'category', ''))), '');
    v_query_filter := NULLIF(lower(trim(COALESCE(v_filters->>'query', ''))), '');
    v_ward_filter := NULLIF(lower(trim(COALESCE(v_filters->>'ward', ''))), '');
    v_has_offer_only := COALESCE((v_filters->>'has_offer')::BOOLEAN, FALSE);

    SELECT COALESCE(promotions_enabled, TRUE) INTO v_promotions_enabled FROM public.platform_operational_settings WHERE id = TRUE;

    IF v_max_dist_m IS NOT NULL THEN
        v_box_radius_m := GREATEST(v_max_dist_m::DOUBLE PRECISION + 500.0, 1000.0);
    END IF;

    IF p_lat IS NOT NULL AND p_lng IS NOT NULL THEN
        v_lat_delta := v_box_radius_m / 111320.0;
        v_lng_delta := v_box_radius_m / (111320.0 * GREATEST(0.2, cos(radians(p_lat))));
    END IF;

    SELECT GREATEST(1, COALESCE(new_restaurant_free_days, 30))
    INTO v_free_days
    FROM public.platform_financial_settings
    WHERE id = TRUE;

    v_local_ts := v_now AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dow := EXTRACT(DOW FROM v_local_ts)::SMALLINT;
    v_yesterday_dow := ((v_dow + 6) % 7)::SMALLINT;
    v_clock := v_local_ts::TIME;

    v_day_start := date_trunc('day', v_local_ts) AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_day_end := v_day_start + INTERVAL '1 day';

    RETURN QUERY
    WITH bbox_branches AS MATERIALIZED (
        SELECT
            b.id AS branch_id,
            b.restaurant_id,
            b.name AS branch_name,
            b.ward,
            b.district,
            b.latitude::DOUBLE PRECISION AS b_lat,
            b.longitude::DOUBLE PRECISION AS b_lng,
            b.operational_mode,
            b.paused_until,
            b.busy_until,
            b.busy_delay_minutes,
            b.base_prep_minutes,
            b.opening_hours,
            b.pickup_enabled,
            b.delivery_enabled,
            b.dine_in_enabled,
            r.name::TEXT AS restaurant_name,
            r.slug::TEXT AS slug,
            r.cuisine::TEXT AS cuisine,
            r.tags,
            r.specialist_category,
            COALESCE(r.approved_storefront_url, r.cover_image_url)::TEXT AS cover_image_url,
            r.cover_card_url::TEXT AS cover_card_url,
            r.logo_url::TEXT AS logo_url,
            r.min_price_tzs AS cached_min_price_tzs,
            r.launched_at,
            COALESCE(r.kitchen_verified, FALSE) AS kitchen_verified,
            COALESCE(r.health_level, 'INSUFFICIENT_DATA')::TEXT AS health_level,
            COALESCE(r.health_boost_suppressed, FALSE) AS health_boost_suppressed,
            CASE
                WHEN p_lat IS NOT NULL AND p_lng IS NOT NULL AND b.latitude IS NOT NULL AND b.longitude IS NOT NULL THEN
                    ROUND(
                        6371000.0 * 2.0 * asin(sqrt(
                            LEAST(1.0,
                                power(sin(radians((b.latitude::DOUBLE PRECISION - p_lat) / 2.0)), 2) +
                                cos(radians(p_lat)) * cos(radians(b.latitude::DOUBLE PRECISION)) *
                                power(sin(radians((b.longitude::DOUBLE PRECISION - p_lng) / 2.0)), 2)
                            )
                        ))
                    )::INTEGER
                ELSE NULL
            END AS distance_m
        FROM public.restaurant_branches b
        JOIN public.restaurants r ON r.id = b.restaurant_id
        WHERE b.is_active = TRUE
          AND r.is_active = TRUE
          AND r.is_published = TRUE
          AND r.is_verified = TRUE
          AND r.verification_status = 'VERIFIED'::public.verification_status_enum
          AND r.launch_status = 'PUBLISHED'
          AND r.archived_at IS NULL
          AND r.name NOT ILIKE '[DELETED]%'
          AND (v_service <> 'PICKUP' OR b.pickup_enabled = TRUE)
          AND (v_service <> 'DELIVERY' OR b.delivery_enabled = TRUE OR b.pickup_enabled = TRUE)
          AND (
              p_lat IS NULL OR p_lng IS NULL
              OR (
                  b.latitude IS NOT NULL
                  AND b.longitude IS NOT NULL
                  AND b.latitude BETWEEN (p_lat - v_lat_delta) AND (p_lat + v_lat_delta)
                  AND b.longitude BETWEEN (p_lng - v_lng_delta) AND (p_lng + v_lng_delta)
              )
          )
          AND (NOT v_verified_kitchen_only OR COALESCE(r.kitchen_verified, FALSE) = TRUE)
    ),
    candidate_ids AS MATERIALIZED (
        SELECT DISTINCT bb.branch_id, bb.restaurant_id FROM bbox_branches bb
    ),
    -- Set-based structured hours lookup (exact checkout rules: mapped service -> PICKUP -> legacy JSONB -> open)
    structured_hours AS MATERIALIZED (
        SELECT
            boh.branch_id,
            BOOL_OR(boh.service_type = v_service_enum) AS has_exact_service,
            BOOL_OR(boh.service_type = 'PICKUP'::public.branch_service_type_enum) AS has_pickup_service,
            BOOL_OR(
                boh.service_type = v_service_enum
                AND boh.day_of_week = v_yesterday_dow
                AND NOT boh.is_closed
                AND boh.closes_at < boh.opens_at
                AND v_clock < boh.closes_at
            ) AS exact_y_overnight_open,
            BOOL_OR(
                boh.service_type = v_service_enum
                AND boh.day_of_week = v_dow
                AND NOT boh.is_closed
                AND (
                    (boh.closes_at < boh.opens_at AND v_clock >= boh.opens_at)
                    OR (boh.closes_at >= boh.opens_at AND v_clock >= boh.opens_at AND v_clock < boh.closes_at)
                )
            ) AS exact_today_open,
            BOOL_OR(
                boh.service_type = 'PICKUP'::public.branch_service_type_enum
                AND boh.day_of_week = v_yesterday_dow
                AND NOT boh.is_closed
                AND boh.closes_at < boh.opens_at
                AND v_clock < boh.closes_at
            ) AS pickup_y_overnight_open,
            BOOL_OR(
                boh.service_type = 'PICKUP'::public.branch_service_type_enum
                AND boh.day_of_week = v_dow
                AND NOT boh.is_closed
                AND (
                    (boh.closes_at < boh.opens_at AND v_clock >= boh.opens_at)
                    OR (boh.closes_at >= boh.opens_at AND v_clock >= boh.opens_at AND v_clock < boh.closes_at)
                )
            ) AS pickup_today_open
        FROM public.branch_operating_hours boh
        WHERE boh.branch_id IN (SELECT ci.branch_id FROM candidate_ids ci)
          AND boh.service_type IN (v_service_enum, 'PICKUP'::public.branch_service_type_enum)
        GROUP BY boh.branch_id
    ),
    prep_stats AS MATERIALIZED (
        SELECT
            o.branch_id,
            PERCENTILE_CONT(0.5) WITHIN GROUP (
                ORDER BY LEAST(90.0, GREATEST(5.0, EXTRACT(EPOCH FROM (o.ready_at - o.accepted_at)) / 60.0))
            ) AS median_prep_min
        FROM public.orders o
        WHERE o.branch_id IN (SELECT ci.branch_id FROM candidate_ids ci)
          AND o.accepted_at IS NOT NULL
          AND o.ready_at IS NOT NULL
          AND o.ready_at > o.accepted_at
          AND o.created_at >= (v_now - INTERVAL '30 days')
        GROUP BY o.branch_id
    ),
    review_stats AS MATERIALIZED (
        SELECT
            rv.restaurant_id,
            COUNT(*)::INTEGER AS pub_reviews_count,
            ROUND(AVG(rv.rating)::NUMERIC, 1) AS pub_avg_rating
        FROM public.reviews rv
        WHERE rv.restaurant_id IN (SELECT ci.restaurant_id FROM candidate_ids ci)
          AND rv.visibility_status = 'PUBLISHED'
        GROUP BY rv.restaurant_id
    ),
    missed_today_stats AS MATERIALIZED (
        SELECT
            o.restaurant_id,
            COUNT(*)::INTEGER AS missed_today
        FROM public.orders o
        WHERE o.restaurant_id IN (SELECT ci.restaurant_id FROM candidate_ids ci)
          AND o.status = 'CANCELLED'::public.order_status_enum
          AND o.cancellation_source = 'SYSTEM'
          AND o.accepted_at IS NULL
          AND o.accept_by_at IS NOT NULL
          AND o.created_at >= v_day_start
          AND o.created_at < v_day_end
        GROUP BY o.restaurant_id
    ),
    latest_health AS MATERIALIZED (
        SELECT DISTINCT ON (hs.restaurant_id)
            hs.restaurant_id,
            hs.late_ready_rate_pct
        FROM public.restaurant_health_snapshots hs
        WHERE hs.restaurant_id IN (SELECT ci.restaurant_id FROM candidate_ids ci)
        ORDER BY hs.restaurant_id, hs.snapshot_date DESC
    ),
    branch_zone_match AS MATERIALIZED (
        SELECT
            bdz.branch_id,
            MIN(bdz.fee_tzs)::INTEGER AS zone_min_fee_tzs
        FROM public.branch_delivery_zones bdz
        WHERE v_ward_filter IS NOT NULL
          AND bdz.is_active = TRUE
          AND bdz.branch_id IN (SELECT ci.branch_id FROM candidate_ids ci)
          AND (
              lower(bdz.zone_name) = v_ward_filter
              OR EXISTS (
                  SELECT 1
                  FROM unnest(bdz.supported_wards) w
                  WHERE lower(trim(w)) = v_ward_filter
              )
          )
        GROUP BY bdz.branch_id
    ),
    legacy_hours_eval AS (
        SELECT
            bb.branch_id,
            CASE WHEN v_yesterday_dow BETWEEN 1 AND 5 THEN bb.opening_hours->>'mon_fri' ELSE bb.opening_hours->>'sat_sun' END AS y_range,
            CASE WHEN v_dow BETWEEN 1 AND 5 THEN bb.opening_hours->>'mon_fri' ELSE bb.opening_hours->>'sat_sun' END AS t_range
        FROM bbox_branches bb
    ),
    evaluated AS (
        SELECT
            bb.branch_id,
            bb.restaurant_id,
            bb.restaurant_name,
            bb.slug,
            bb.cuisine,
            bb.cover_image_url,
            bb.cover_card_url,
            bb.logo_url,
            COALESCE(NULLIF(trim(bb.ward), ''), NULLIF(trim(bb.district), ''))::TEXT AS area_label,
            bb.branch_name::TEXT AS branch_name,
            bb.b_lat AS branch_lat,
            bb.b_lng AS branch_lng,
            bb.distance_m,
            (
                bb.delivery_enabled = TRUE
                AND (
                    (
                        bdp.branch_id IS NOT NULL
                        AND bdp.configuration_confirmed = TRUE
                        AND (bb.distance_m IS NULL OR bb.distance_m <= bdp.max_delivery_distance_meters)
                    )
                    OR (bzm.branch_id IS NOT NULL)
                )
                AND (p_lat IS NULL OR p_lng IS NULL OR NOT EXISTS (SELECT 1 FROM public._paused_zone_for_point(p_lat, p_lng, 'DELIVERY_INTO_AREA')))
            ) AS can_deliver,
            CASE
                WHEN bb.delivery_enabled = TRUE
                     AND bdp.branch_id IS NOT NULL
                     AND bdp.configuration_confirmed = TRUE
                     AND (bb.distance_m IS NULL OR bb.distance_m <= bdp.max_delivery_distance_meters)
                THEN
                    LEAST(
                        bdp.maximum_fee_tzs,
                        GREATEST(
                            bdp.minimum_fee_tzs,
                            bdp.base_fee_tzs + (
                                CASE
                                    WHEN GREATEST(0, CEIL(COALESCE(bb.distance_m, 0) * 1.3) - bdp.included_distance_meters) > 0
                                         AND bdp.billing_increment_meters > 0
                                    THEN CEIL(
                                        GREATEST(0, CEIL(COALESCE(bb.distance_m, 0) * 1.3) - bdp.included_distance_meters)::NUMERIC
                                        / bdp.billing_increment_meters::NUMERIC
                                    )::INTEGER * bdp.fee_per_increment_tzs
                                    ELSE 0
                                END
                            )
                        )
                    )::INTEGER
                WHEN bb.delivery_enabled = TRUE AND bzm.branch_id IS NOT NULL THEN
                    bzm.zone_min_fee_tzs
                ELSE NULL
            END AS delivery_fee_from_tzs,
            GREATEST(
                10,
                ROUND(
                    COALESCE(ps.median_prep_min, bb.base_prep_minutes::DOUBLE PRECISION, 20.0)
                    + CASE
                        WHEN bb.operational_mode = 'BUSY'::public.branch_operational_mode_enum
                             AND (bb.busy_until IS NULL OR bb.busy_until > v_now)
                        THEN COALESCE(bb.busy_delay_minutes, 0)
                        ELSE 0
                      END
                )::INTEGER
                + CASE
                    WHEN v_service = 'DELIVERY' AND bb.distance_m IS NOT NULL
                    THEN CEIL(bb.distance_m::NUMERIC / 300.0)::INTEGER
                    ELSE 0
                  END
            )::INTEGER AS base_eta_min,
            -- Set-based open_now evaluation (identical rules to is_branch_open_at)
            (
                bb.operational_mode <> 'CLOSED'::public.branch_operational_mode_enum
                AND NOT (
                    bb.operational_mode = 'PAUSED'::public.branch_operational_mode_enum
                    AND (bb.paused_until IS NULL OR bb.paused_until > v_now)
                )
                AND (
                    CASE
                        WHEN sh.has_exact_service THEN (COALESCE(sh.exact_y_overnight_open, FALSE) OR COALESCE(sh.exact_today_open, FALSE))
                        WHEN sh.has_pickup_service THEN (COALESCE(sh.pickup_y_overnight_open, FALSE) OR COALESCE(sh.pickup_today_open, FALSE))
                        WHEN bb.opening_hours IS NULL OR bb.opening_hours = '{}'::jsonb THEN TRUE
                        WHEN NULLIF(trim(COALESCE(lhe.y_range, '')), '') IS NULL AND NULLIF(trim(COALESCE(lhe.t_range, '')), '') IS NULL THEN TRUE
                        WHEN lhe.y_range ~ '^[0-9]{2}:[0-9]{2}-[0-9]{2}:[0-9]{2}$'
                             AND split_part(lhe.y_range, '-', 2)::TIME < split_part(lhe.y_range, '-', 1)::TIME
                             AND v_clock < split_part(lhe.y_range, '-', 2)::TIME
                        THEN TRUE
                        WHEN NULLIF(trim(COALESCE(lhe.t_range, '')), '') IS NULL THEN TRUE
                        WHEN lower(trim(lhe.t_range)) = 'closed' THEN FALSE
                        WHEN lhe.t_range ~ '^[0-9]{2}:[0-9]{2}-[0-9]{2}:[0-9]{2}$' THEN
                            CASE
                                WHEN split_part(lhe.t_range, '-', 2)::TIME < split_part(lhe.t_range, '-', 1)::TIME
                                THEN v_clock >= split_part(lhe.t_range, '-', 1)::TIME
                                ELSE v_clock >= split_part(lhe.t_range, '-', 1)::TIME AND v_clock < split_part(lhe.t_range, '-', 2)::TIME
                            END
                        ELSE TRUE
                    END
                )
            ) AS open_now,
            bb.operational_mode::TEXT AS operational_mode,
            (
                bb.operational_mode = 'PAUSED'::public.branch_operational_mode_enum
                AND (bb.paused_until IS NULL OR bb.paused_until > v_now)
            ) AS is_paused,
            (
                bb.operational_mode = 'BUSY'::public.branch_operational_mode_enum
                AND (bb.busy_until IS NULL OR bb.busy_until > v_now)
            ) AS is_busy,
            bb.cached_min_price_tzs AS min_price_tzs,
            COALESCE(rs.pub_reviews_count, 0)::INTEGER AS reviews_count,
            CASE
                WHEN COALESCE(rs.pub_reviews_count, 0) >= 3 THEN rs.pub_avg_rating::NUMERIC(3,1)
                ELSE NULL
            END AS rating,
            (
                bb.launched_at IS NOT NULL
                AND v_now >= bb.launched_at
                AND v_now < (bb.launched_at + make_interval(days => v_free_days))
            ) AS is_new,
            (
                bb.launched_at IS NOT NULL
                AND v_now >= bb.launched_at
                AND v_now < (bb.launched_at + make_interval(days => v_free_days))
                AND NOT bb.health_boost_suppressed
                AND NOT (COALESCE(rs.pub_reviews_count, 0) >= 5 AND COALESCE(rs.pub_avg_rating, 5.0) < 3.8)
                AND COALESCE(mt.missed_today, 0) < 2
            ) AS boost_eligible,
            bb.kitchen_verified,
            (
                COALESCE(v_promotions_enabled, TRUE)
                AND EXISTS (
                    SELECT 1 FROM public.promotions pr
                    WHERE pr.status = 'ACTIVE'
                      AND pr.starts_at <= v_now
                      AND pr.ends_at > v_now
                      AND (pr.restaurant_id IS NULL OR pr.restaurant_id = bb.restaurant_id)
                      AND (pr.branch_ids IS NULL OR bb.branch_id = ANY(pr.branch_ids))
                      AND public._is_promotion_eligible_for_user(pr, v_viewer_id, v_now)
                )
            ) AS has_active_offer,
            bb.health_level,
            COALESCE(lh.late_ready_rate_pct, 10.0) AS late_ready_rate_pct,
            bb.pickup_enabled,
            bb.delivery_enabled,
            bb.dine_in_enabled
        FROM bbox_branches bb
        LEFT JOIN structured_hours sh ON sh.branch_id = bb.branch_id
        LEFT JOIN legacy_hours_eval lhe ON lhe.branch_id = bb.branch_id
        LEFT JOIN public.branch_delivery_pricing bdp ON bdp.branch_id = bb.branch_id
        LEFT JOIN prep_stats ps ON ps.branch_id = bb.branch_id
        LEFT JOIN review_stats rs ON rs.restaurant_id = bb.restaurant_id
        LEFT JOIN missed_today_stats mt ON mt.restaurant_id = bb.restaurant_id
        LEFT JOIN latest_health lh ON lh.restaurant_id = bb.restaurant_id
        LEFT JOIN branch_zone_match bzm ON bzm.branch_id = bb.branch_id
        WHERE (v_max_dist_m IS NULL OR (bb.distance_m IS NOT NULL AND bb.distance_m <= v_max_dist_m))
          AND (v_max_price IS NULL OR (bb.cached_min_price_tzs IS NOT NULL AND bb.cached_min_price_tzs <= v_max_price))
          AND (
              v_cuisine_filter IS NULL
              OR lower(COALESCE(bb.cuisine, '')) LIKE '%' || v_cuisine_filter || '%'
              OR lower(COALESCE(bb.specialist_category, '')) LIKE '%' || v_cuisine_filter || '%'
              OR EXISTS (
                  SELECT 1 FROM unnest(COALESCE(bb.tags, '{}'::text[])) tg
                  WHERE lower(tg) LIKE '%' || v_cuisine_filter || '%'
              )
              OR EXISTS (
                  SELECT 1
                  FROM public.menu_items mi
                  WHERE mi.restaurant_id = bb.restaurant_id
                    AND mi.is_available = TRUE
                    AND mi.is_archived = FALSE
                    AND (
                        lower(mi.name_en) LIKE '%' || v_cuisine_filter || '%'
                        OR lower(mi.name_sw) LIKE '%' || v_cuisine_filter || '%'
                    )
              )
          )
          AND (
              v_query_filter IS NULL
              OR lower(bb.restaurant_name) LIKE '%' || v_query_filter || '%'
              OR lower(COALESCE(bb.cuisine, '')) LIKE '%' || v_query_filter || '%'
              OR lower(COALESCE(bb.ward, '')) LIKE '%' || v_query_filter || '%'
              OR lower(COALESCE(bb.district, '')) LIKE '%' || v_query_filter || '%'
              OR EXISTS (
                  SELECT 1
                  FROM public.menu_items mi
                  WHERE mi.restaurant_id = bb.restaurant_id
                    AND mi.is_available = TRUE
                    AND mi.is_archived = FALSE
                    AND (
                        lower(mi.name_en) LIKE '%' || v_query_filter || '%'
                        OR lower(mi.name_sw) LIKE '%' || v_query_filter || '%'
                    )
              )
          )
    ),
    filtered AS (
        SELECT
            e.*,
            CASE WHEN v_service = 'DELIVERY' AND NOT e.can_deliver THEN 'FARTHER_AWAY' ELSE 'PRIMARY' END AS result_group,
            CASE WHEN v_service = 'DELIVERY' AND NOT e.can_deliver THEN 1 ELSE 0 END AS group_rank,
            (
                (60.0 / (1.0 + COALESCE(e.distance_m, 5000)::NUMERIC / 2500.0))
                + (
                    CASE
                        WHEN e.reviews_count >= 3 AND e.rating IS NOT NULL
                        THEN ((e.rating - 1.0) / 4.0) * 18.0
                        ELSE 10.0
                    END
                )
                + (((100.0 - LEAST(100.0, GREATEST(0.0, e.late_ready_rate_pct))) / 100.0) * 7.0)
                + (
                    CASE e.health_level
                        WHEN 'GOOD' THEN 5.0
                        WHEN 'INSUFFICIENT_DATA' THEN 3.0
                        WHEN 'WATCH' THEN 1.0
                        ELSE 0.0
                    END
                )
                + (CASE WHEN e.kitchen_verified THEN 3.0 ELSE 0.0 END)
            )::NUMERIC AS base_score
        FROM evaluated e
        WHERE (NOT v_open_now_only OR e.open_now = TRUE)
          AND (NOT v_has_offer_only OR e.has_active_offer = TRUE)
          AND NOT EXISTS (SELECT 1 FROM public._paused_zone_for_point(e.branch_lat, e.branch_lng, 'RESTAURANTS_IN_AREA'))
    ),
    base_ranked AS (
        SELECT
            f.*,
            ROW_NUMBER() OVER (
                PARTITION BY f.group_rank, f.open_now
                ORDER BY
                    CASE WHEN v_sort = 'RECOMMENDED' THEN f.base_score END DESC NULLS LAST,
                    CASE WHEN v_sort = 'NEAREST' THEN COALESCE(f.distance_m, 999999999) END ASC,
                    CASE WHEN v_sort = 'FASTEST' THEN f.base_eta_min END ASC,
                    CASE WHEN v_sort = 'CHEAPEST' THEN COALESCE(f.min_price_tzs, 999999999) END ASC,
                    CASE WHEN v_sort = 'TOP_RATED' THEN (CASE WHEN f.reviews_count >= 5 THEN 0 ELSE 1 END) END ASC,
                    CASE WHEN v_sort = 'TOP_RATED' THEN COALESCE(f.rating, 0) END DESC,
                    CASE WHEN v_sort = 'TOP_RATED' THEN f.reviews_count END DESC,
                    COALESCE(f.distance_m, 999999999) ASC,
                    f.branch_id ASC
            ) AS base_pos,
            ROW_NUMBER() OVER (
                PARTITION BY f.group_rank, f.open_now
                ORDER BY
                    (f.base_score + CASE WHEN f.boost_eligible OR (f.has_active_offer AND f.health_level NOT IN ('AT_RISK', 'REVIEW')) THEN 8.0 ELSE 0.0 END) DESC,
                    COALESCE(f.distance_m, 999999999) ASC,
                    f.branch_id ASC
            ) AS boosted_pos
        FROM filtered f
    ),
    final_ordered AS (
        SELECT
            br.*,
            ROW_NUMBER() OVER (
                ORDER BY
                    br.group_rank ASC,
                    br.open_now DESC,
                    CASE
                        WHEN v_sort = 'RECOMMENDED' THEN
                            CASE
                                WHEN (br.boost_eligible OR (br.has_active_offer AND br.health_level NOT IN ('AT_RISK', 'REVIEW'))) AND br.base_pos > 3 THEN GREATEST(3, br.boosted_pos)
                                ELSE br.base_pos
                            END
                        ELSE br.base_pos
                    END ASC,
                    br.base_pos ASC,
                    br.branch_id ASC
            )::INTEGER AS final_rank
        FROM base_ranked br
    ),
    paged AS (
        SELECT
            fo.*,
            (COUNT(*) OVER ())::INTEGER AS total_matched
        FROM final_ordered fo
        ORDER BY fo.final_rank ASC
        LIMIT v_limit
        OFFSET v_offset
    )
    SELECT
        p.branch_id,
        p.restaurant_id,
        p.restaurant_name,
        p.slug,
        p.cuisine,
        p.cover_image_url,
        p.cover_card_url,
        p.logo_url,
        p.area_label,
        p.branch_name,
        p.branch_lat,
        p.branch_lng,
        p.distance_m,
        p.can_deliver,
        p.delivery_fee_from_tzs,
        p.base_eta_min AS eta_min,
        (p.base_eta_min + 10)::INTEGER AS eta_max,
        p.open_now,
        -- Compute next_open_at strictly for the <= v_limit paged rows when closed
        CASE
            WHEN NOT p.open_now THEN public.get_branch_next_open_at(p.branch_id, v_now, v_service)
            ELSE NULL
        END AS next_open_at,
        p.operational_mode,
        p.is_paused,
        p.is_busy,
        p.min_price_tzs,
        p.rating,
        p.reviews_count,
        p.is_new,
        p.kitchen_verified,
        p.health_level,
        p.pickup_enabled,
        p.delivery_enabled,
        p.dine_in_enabled,
        p.result_group,
        p.final_rank AS rank_position,
        CASE
            WHEN (v_offset + v_limit) < p.total_matched THEN (v_offset + v_limit)::TEXT
            ELSE NULL
        END AS next_cursor
    FROM paged p
    ORDER BY p.final_rank ASC;
END;
$$;


CREATE OR REPLACE FUNCTION public.get_home_feed(
    p_lat     DOUBLE PRECISION DEFAULT NULL,
    p_lng     DOUBLE PRECISION DEFAULT NULL,
    p_service TEXT DEFAULT 'DELIVERY'
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now TIMESTAMPTZ := clock_timestamp();
    v_dar_day_start TIMESTAMPTZ := date_trunc('day', v_now AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam';
    v_dar_day_end TIMESTAMPTZ := v_dar_day_start + INTERVAL '1 day';
    v_service TEXT := CASE upper(trim(COALESCE(p_service, 'DELIVERY')))
        WHEN 'PICKUP'   THEN 'PICKUP'
        WHEN 'TAKEAWAY' THEN 'PICKUP'
        ELSE 'DELIVERY'
    END;
    v_restaurants JSONB := '[]'::jsonb;
    v_farther_away JSONB := '[]'::jsonb;
    v_new_near_you JSONB := '[]'::jsonb;
    v_popular_dishes JSONB := '[]'::jsonb;
    v_next_cursor TEXT := NULL;
    v_viewer_id UUID := auth.uid();
    v_local_clock TIME := (v_now AT TIME ZONE 'Africa/Dar_es_Salaam')::TIME;
    v_promotions_enabled BOOLEAN := TRUE;
    v_order_again JSONB := '[]'::jsonb;
    v_right_now_dishes JSONB := '[]'::jsonb;
    v_under_5000_dishes JSONB := '[]'::jsonb;
    v_offers_near_you JSONB := '[]'::jsonb;
BEGIN
    SELECT COALESCE(promotions_enabled, TRUE) INTO v_promotions_enabled FROM public.platform_operational_settings WHERE id = TRUE;
    WITH feed_pool AS MATERIALIZED (
        SELECT *
        FROM public.get_discovery_feed(p_lat, p_lng, v_service, 'RECOMMENDED', '{}'::jsonb, NULL, 50)
    ),
    feed_page AS (
        SELECT *
        FROM feed_pool
        WHERE rank_position <= 20
    ),
    open_serviceable_pool AS MATERIALIZED (
        SELECT *
        FROM feed_pool f
        WHERE f.open_now = TRUE
          AND (v_service = 'PICKUP' OR f.can_deliver = TRUE)
    ),
    new_dedup AS (
        SELECT DISTINCT ON (osp.restaurant_id)
            osp.*
        FROM open_serviceable_pool osp
        WHERE osp.is_new = TRUE
        ORDER BY osp.restaurant_id, COALESCE(osp.distance_m, 999999999) ASC
    ),
    new_top8 AS (
        SELECT *
        FROM new_dedup
        ORDER BY COALESCE(distance_m, 999999999) ASC, branch_id ASC
        LIMIT 8
    ),
    dish_orders_14d AS MATERIALIZED (
        SELECT
            oi.menu_item_id,
            o.branch_id,
            SUM(oi.quantity)::INTEGER AS orders_14d
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.branch_id IN (SELECT osp.branch_id FROM open_serviceable_pool osp)
          AND o.status <> 'CANCELLED'::public.order_status_enum
          AND o.created_at >= (v_now - INTERVAL '14 days')
          AND oi.menu_item_id IS NOT NULL
        GROUP BY oi.menu_item_id, o.branch_id
    ),
    dish_sold_today AS MATERIALIZED (
        SELECT
            oi.menu_item_id,
            o.branch_id,
            COALESCE(SUM(oi.quantity), 0)::INTEGER AS sold_today
        FROM public.order_items oi
        JOIN public.orders o ON o.id = oi.order_id
        WHERE o.branch_id IN (SELECT osp.branch_id FROM open_serviceable_pool osp)
          AND o.created_at >= v_dar_day_start
          AND o.created_at < v_dar_day_end
          AND o.status <> 'CANCELLED'::public.order_status_enum
          AND (
              o.payment_status = 'SUCCESS'::public.payment_status_enum
              OR o.created_at > (v_now - INTERVAL '15 minutes')
          )
          AND oi.menu_item_id IS NOT NULL
        GROUP BY oi.menu_item_id, o.branch_id
    ),
    eligible_dishes AS (
        SELECT DISTINCT ON (mi.id)
            mi.id AS menu_item_id,
            mi.name_en,
            mi.name_sw,
            mi.description_en,
            mi.description_sw,
            mi.daypart_start,
            mi.daypart_end,
            mi.photo_url,
            mi.photo_card_url,
            COALESCE(bmi.price_tzs, mi.price_tzs)::INTEGER AS price_tzs,
            osp.restaurant_id,
            osp.restaurant_name,
            osp.branch_id,
            osp.area_label,
            osp.cuisine,
            osp.distance_m,
            osp.eta_min,
            osp.eta_max,
            osp.delivery_fee_from_tzs,
            osp.rating AS restaurant_rating,
            osp.reviews_count AS restaurant_reviews_count,
            osp.kitchen_verified,
            COALESCE(d14.orders_14d, 0)::INTEGER AS orders_14d,
            CASE
                WHEN bmi.daily_limit IS NULL THEN NULL::INTEGER
                WHEN GREATEST(bmi.daily_limit - COALESCE(dst.sold_today, 0), 0) <= 3
                    THEN GREATEST(bmi.daily_limit - COALESCE(dst.sold_today, 0), 0)::INTEGER
                ELSE NULL::INTEGER
            END AS remaining_today,
            (
                bmi.daily_limit IS NOT NULL
                AND GREATEST(bmi.daily_limit - COALESCE(dst.sold_today, 0), 0) = 0
            ) AS is_sold_out_today,
            NULLIF(
                GREATEST(
                    COALESCE(rb.prices_confirmed_at, '1970-01-01'::timestamptz),
                    COALESCE(bmi.last_price_verified_at, '1970-01-01'::timestamptz),
                    COALESCE(mi.last_price_verified_at, '1970-01-01'::timestamptz)
                ),
                '1970-01-01'::timestamptz
            ) AS price_verified_at,
            (
                NULLIF(
                    GREATEST(
                        COALESCE(rb.prices_confirmed_at, '1970-01-01'::timestamptz),
                        COALESCE(bmi.last_price_verified_at, '1970-01-01'::timestamptz),
                        COALESCE(mi.last_price_verified_at, '1970-01-01'::timestamptz)
                    ),
                    '1970-01-01'::timestamptz
                ) >= (v_now - INTERVAL '14 days')
            ) AS is_price_verified,
            CASE
                WHEN COALESCE(dra.verified_rating_count, 0) >= 3 THEN ROUND(dra.average_rating, 1)
                ELSE osp.rating
            END AS dish_rating,
            (
                (LEAST(40.0, LN(1.0 + COALESCE(d14.orders_14d, 0)::NUMERIC) * 14.0))
                + (
                    CASE
                        WHEN COALESCE(dra.verified_rating_count, 0) >= 3 THEN (dra.average_rating / 5.0) * 25.0
                        WHEN osp.rating IS NOT NULL THEN (osp.rating / 5.0) * 22.0
                        ELSE 14.0
                    END
                )
                + (35.0 / (1.0 + COALESCE(osp.distance_m, 4000)::NUMERIC / 2500.0))
            )::NUMERIC AS dish_score
        FROM open_serviceable_pool osp
        JOIN public.restaurant_branches rb ON rb.id = osp.branch_id
        JOIN public.menu_items mi ON mi.restaurant_id = osp.restaurant_id
        LEFT JOIN public.branch_menu_items bmi
               ON bmi.branch_id = osp.branch_id
              AND bmi.menu_item_id = mi.id
        LEFT JOIN dish_orders_14d d14
               ON d14.menu_item_id = mi.id
              AND d14.branch_id = osp.branch_id
        LEFT JOIN dish_sold_today dst
               ON dst.menu_item_id = mi.id
              AND dst.branch_id = osp.branch_id
        LEFT JOIN public.dish_rating_aggregates dra
               ON dra.menu_item_id = mi.id
        WHERE mi.is_available = TRUE
          AND mi.is_archived = FALSE
          AND COALESCE(mi.stock_status::TEXT, 'IN_STOCK') <> 'OUT_OF_STOCK'
          AND (mi.unavailable_until IS NULL OR mi.unavailable_until <= v_now)
          AND COALESCE(bmi.is_available, TRUE) = TRUE
          AND COALESCE(bmi.stock_status, 'IN_STOCK') <> 'OUT_OF_STOCK'
          AND COALESCE(bmi.operational_status::TEXT, 'IN_STOCK') <> 'OUT_OF_STOCK'
          AND (bmi.unavailable_until IS NULL OR bmi.unavailable_until <= v_now)
          AND (bmi.daily_limit IS NULL OR GREATEST(bmi.daily_limit - COALESCE(dst.sold_today, 0), 0) > 0)
          AND COALESCE(bmi.price_tzs, mi.price_tzs) > 0
        ORDER BY mi.id, COALESCE(osp.distance_m, 999999999) ASC
    ),
    capped_per_restaurant AS (
        SELECT
            ed.*,
            ROW_NUMBER() OVER (
                PARTITION BY ed.restaurant_id
                ORDER BY ed.dish_score DESC, ed.orders_14d DESC, ed.menu_item_id ASC
            ) AS per_rest_rank
        FROM eligible_dishes ed
    ),
    top_dishes AS (
        SELECT *
        FROM capped_per_restaurant
        WHERE per_rest_rank <= 2
        ORDER BY dish_score DESC, orders_14d DESC, COALESCE(distance_m, 999999999) ASC, menu_item_id ASC
        LIMIT 10
    ),
    right_now_top AS (
        SELECT *
        FROM eligible_dishes ed
        WHERE ed.daypart_start IS NOT NULL
          AND ed.daypart_end IS NOT NULL
          AND (
              (ed.daypart_start <= ed.daypart_end AND v_local_clock >= ed.daypart_start AND v_local_clock <= ed.daypart_end)
              OR (ed.daypart_start > ed.daypart_end AND (v_local_clock >= ed.daypart_start OR v_local_clock <= ed.daypart_end))
          )
        ORDER BY ed.dish_score DESC, ed.orders_14d DESC, COALESCE(ed.distance_m, 999999999) ASC, ed.menu_item_id ASC
        LIMIT 10
    ),
    under_5000_top AS (
        SELECT *
        FROM eligible_dishes ed
        WHERE ed.price_tzs <= 5000
        ORDER BY COALESCE(ed.dish_rating, 0) DESC, COALESCE(ed.distance_m, 999999999) ASC, ed.price_tzs ASC, ed.menu_item_id ASC
        LIMIT 10
    ),
    offers_top AS (
        SELECT osp.*
        FROM open_serviceable_pool osp
        WHERE COALESCE(v_promotions_enabled, TRUE)
          AND EXISTS (
              SELECT 1 FROM public.promotions pr
              WHERE pr.status = 'ACTIVE'
                AND pr.starts_at <= v_now
                AND pr.ends_at > v_now
                AND (pr.restaurant_id IS NULL OR pr.restaurant_id = osp.restaurant_id)
                AND (pr.branch_ids IS NULL OR osp.branch_id = ANY(pr.branch_ids))
                AND public._is_promotion_eligible_for_user(pr, v_viewer_id, v_now)
          )
        ORDER BY osp.rank_position ASC
        LIMIT 10
    )
    SELECT
        COALESCE(
            (SELECT jsonb_agg(row_to_json(fp)::jsonb ORDER BY fp.rank_position)
             FROM feed_page fp
             WHERE fp.result_group = 'PRIMARY'),
            '[]'::jsonb
        ),
        COALESCE(
            (SELECT jsonb_agg(row_to_json(fp)::jsonb ORDER BY fp.rank_position)
             FROM feed_page fp
             WHERE fp.result_group = 'FARTHER_AWAY'),
            '[]'::jsonb
        ),
        COALESCE(
            (SELECT jsonb_agg(row_to_json(nt)::jsonb ORDER BY COALESCE(nt.distance_m, 999999999) ASC, nt.branch_id ASC)
             FROM new_top8 nt),
            '[]'::jsonb
        ),
        COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'menu_item_id', td.menu_item_id,
                    'name_en', td.name_en,
                    'name_sw', td.name_sw,
                    'description_en', td.description_en,
                    'description_sw', td.description_sw,
                    'photo_url', td.photo_url,
                    'photo_card_url', td.photo_card_url,
                    'price_tzs', td.price_tzs,
                    'restaurant_id', td.restaurant_id,
                    'restaurant_name', td.restaurant_name,
                    'branch_id', td.branch_id,
                    'area_label', td.area_label,
                    'cuisine', td.cuisine,
                    'distance_m', td.distance_m,
                    'eta_min', td.eta_min,
                    'eta_max', td.eta_max,
                    'delivery_fee_from_tzs', td.delivery_fee_from_tzs,
                    'rating', td.dish_rating,
                    'restaurant_rating', td.restaurant_rating,
                    'restaurant_reviews_count', td.restaurant_reviews_count,
                    'kitchen_verified', td.kitchen_verified,
                    'orders_14d', td.orders_14d,
                    'remaining_today', td.remaining_today,
                    'is_sold_out_today', td.is_sold_out_today,
                    'price_verified_at', td.price_verified_at,
                    'is_price_verified', td.is_price_verified
                )
                ORDER BY td.dish_score DESC, td.orders_14d DESC, td.menu_item_id ASC
             ) FROM top_dishes td),
            '[]'::jsonb
        ),
        CASE
            WHEN (SELECT COUNT(*) FROM feed_pool) > 20 THEN '20'
            ELSE NULL
        END,
        COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'menu_item_id', rn.menu_item_id, 'name_en', rn.name_en, 'name_sw', rn.name_sw,
                    'description_en', rn.description_en, 'description_sw', rn.description_sw,
                    'photo_url', rn.photo_url, 'photo_card_url', rn.photo_card_url,
                    'price_tzs', rn.price_tzs, 'restaurant_id', rn.restaurant_id,
                    'restaurant_name', rn.restaurant_name, 'branch_id', rn.branch_id,
                    'area_label', rn.area_label, 'cuisine', rn.cuisine, 'distance_m', rn.distance_m,
                    'eta_min', rn.eta_min, 'eta_max', rn.eta_max,
                    'delivery_fee_from_tzs', rn.delivery_fee_from_tzs, 'rating', rn.dish_rating,
                    'restaurant_rating', rn.restaurant_rating, 'restaurant_reviews_count', rn.restaurant_reviews_count,
                    'kitchen_verified', rn.kitchen_verified, 'orders_14d', rn.orders_14d,
                    'remaining_today', rn.remaining_today, 'is_sold_out_today', rn.is_sold_out_today,
                    'price_verified_at', rn.price_verified_at, 'is_price_verified', rn.is_price_verified
                ) ORDER BY rn.dish_score DESC, rn.orders_14d DESC, rn.menu_item_id ASC
            ) FROM right_now_top rn),
            '[]'::jsonb
        ),
        COALESCE(
            (SELECT jsonb_agg(
                jsonb_build_object(
                    'menu_item_id', u5.menu_item_id, 'name_en', u5.name_en, 'name_sw', u5.name_sw,
                    'description_en', u5.description_en, 'description_sw', u5.description_sw,
                    'photo_url', u5.photo_url, 'photo_card_url', u5.photo_card_url,
                    'price_tzs', u5.price_tzs, 'restaurant_id', u5.restaurant_id,
                    'restaurant_name', u5.restaurant_name, 'branch_id', u5.branch_id,
                    'area_label', u5.area_label, 'cuisine', u5.cuisine, 'distance_m', u5.distance_m,
                    'eta_min', u5.eta_min, 'eta_max', u5.eta_max,
                    'delivery_fee_from_tzs', u5.delivery_fee_from_tzs, 'rating', u5.dish_rating,
                    'restaurant_rating', u5.restaurant_rating, 'restaurant_reviews_count', u5.restaurant_reviews_count,
                    'kitchen_verified', u5.kitchen_verified, 'orders_14d', u5.orders_14d,
                    'remaining_today', u5.remaining_today, 'is_sold_out_today', u5.is_sold_out_today,
                    'price_verified_at', u5.price_verified_at, 'is_price_verified', u5.is_price_verified
                ) ORDER BY COALESCE(u5.dish_rating, 0) DESC, COALESCE(u5.distance_m, 999999999) ASC, u5.price_tzs ASC, u5.menu_item_id ASC
            ) FROM under_5000_top u5),
            '[]'::jsonb
        ),
        COALESCE(
            (SELECT jsonb_agg(row_to_json(ot)::jsonb ORDER BY ot.rank_position ASC) FROM offers_top ot),
            '[]'::jsonb
        )
    INTO v_restaurants, v_farther_away, v_new_near_you, v_popular_dishes, v_next_cursor, v_right_now_dishes, v_under_5000_dishes, v_offers_near_you;

    IF v_viewer_id IS NOT NULL THEN
        SELECT COALESCE(jsonb_agg(sub.obj ORDER BY sub.created_at DESC), '[]'::jsonb)
        INTO v_order_again
        FROM (
            SELECT DISTINCT ON (o.restaurant_id)
                o.created_at,
                jsonb_build_object(
                    'order_id', o.id,
                    'order_number', o.order_number,
                    'restaurant_id', o.restaurant_id,
                    'restaurant_name', r.name,
                    'branch_id', o.branch_id,
                    'total_tzs', o.total_tzs,
                    'created_at', o.created_at,
                    'items', COALESCE((
                        SELECT jsonb_agg(jsonb_build_object(
                            'menu_item_id', oi.menu_item_id,
                            'item_name', COALESCE(oi.item_name_snapshot, oi.item_name),
                            'quantity', oi.quantity
                        ) ORDER BY oi.id ASC)
                        FROM public.order_items oi
                        WHERE oi.order_id = o.id
                    ), '[]'::jsonb)
                ) AS obj
            FROM public.orders o
            JOIN public.restaurants r ON r.id = o.restaurant_id
            WHERE o.user_id = v_viewer_id
              AND o.status = 'COMPLETED'::public.order_status_enum
              AND o.branch_id IS NOT NULL
              AND public.is_branch_open_at(o.branch_id, v_now, v_service)
            ORDER BY o.restaurant_id, o.created_at DESC
        ) sub
        LIMIT 5;
    END IF;

    RETURN jsonb_build_object(
        'service', v_service,
        'new_near_you', v_new_near_you,
        'popular_dishes', v_popular_dishes,
        'restaurants', v_restaurants,
        'farther_away', v_farther_away,
        'order_again', v_order_again,
        'right_now_dishes', v_right_now_dishes,
        'under_5000_dishes', v_under_5000_dishes,
        'offers_near_you', v_offers_near_you,
        'next_cursor', v_next_cursor,
        'generated_at', v_now
    );
END;
$$;

