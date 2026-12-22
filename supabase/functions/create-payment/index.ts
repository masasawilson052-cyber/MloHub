import { withObserve } from '../_shared/observe.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeadersFor } from '../_shared/cors.ts';
import { PaymentGatewayFactory } from '../_shared/payments/PaymentGatewayFactory.ts';
import { isPaymentMethodEnabled } from '../_shared/payments/enabledMethods.ts';
import { enforceRateLimit, getRequestIp } from '../_shared/security/rateLimit.ts';
import { resolveSupersedePendingPayment } from './supersede.ts';
import type {
  PaymentMethodCode,
  PaymentType,
} from '../_shared/payments/paymentTypes.ts';

function dbPaymentMethod(method: PaymentMethodCode): string {
  switch (method) {
    case 'MPESA':
      return 'M_PESA';
    case 'AIRTEL_MONEY':
      return 'AIRTEL_MONEY';
    case 'MIXX_BY_YAS':
      return 'MIXX_BY_YAS';
    case 'HALOPESA':
      return 'HALOPESA';
    case 'CRDB':
      return 'CRDB';
    case 'NMB':
      return 'NMB';
    case 'CARD':
      return 'CARD';
    default:
      throw new Error(
        `Unsupported gateway payment method: ${method}`
      );
  }
}

Deno.serve(withObserve('create-payment', async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  const response = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
      },
    });

  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      headers: corsHeaders,
    });
  }

  if (req.method !== 'POST') {
    return response(405, {
      success: false,
      error: 'METHOD_NOT_ALLOWED',
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return response(500, {
        success: false,
        error: 'SERVER_CONFIGURATION_ERROR',
      });
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return response(401, {
        success: false,
        error: 'UNAUTHORIZED',
      });
    }

    const token = authHeader.substring('Bearer '.length);
    const userClient = createClient(
      supabaseUrl,
      anonKey,
      {
        global: {
          headers: {
            Authorization: authHeader,
          },
        },
      }
    );

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser(token);

    if (authError || !user) {
      return response(401, {
        success: false,
        error: 'INVALID_SESSION',
      });
    }

    const adminClient = createClient(
      supabaseUrl,
      serviceRoleKey
    );

    const clientIp = getRequestIp(req);

    // Rate limit 1: User limit - user:<userId>:create-payment (max 8 hits / 60s)
    const userRateLimit = await enforceRateLimit(adminClient, {
      key: `user:${user.id}:create-payment`,
      action: 'CREATE_PAYMENT',
      maxHits: 8,
      windowSeconds: 60,
      ipAddress: clientIp,
      identifier: user.id,
      failClosed: true,
    });

    if (!userRateLimit.allowed) {
      const retryAfter = Math.max(
        1,
        Math.ceil((userRateLimit.resetAt.getTime() - Date.now()) / 1000)
      );
      return new Response(
        JSON.stringify({
          success: false,
          error: 'RATE_LIMIT_EXCEEDED',
          message:
            'Too many payment creation attempts. Please wait a moment before trying again.',
        }),
        {
          status: 429,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
            'Retry-After': String(retryAfter),
          },
        }
      );
    }

    const body = await req.json();
    const {
      orderId,
      reservationId,
      customMealRequestId,
      quoteId,
      methodCode,
      paymentType: requestedPaymentType = 'ORDER_FULL',
      payerPhone,
      idempotencyKey: bodyIdemKey,
      idempotency_key: bodySnakeIdemKey,
    } = body as {
      orderId?: string;
      reservationId?: string;
      customMealRequestId?: string;
      quoteId?: string;
      methodCode?: PaymentMethodCode;
      paymentType?: PaymentType;
      payerPhone?: string;
      idempotencyKey?: string;
      idempotency_key?: string;
    };
    let paymentType = requestedPaymentType;
    const idempotencyKey = (bodyIdemKey || bodySnakeIdemKey || req.headers.get('Idempotency-Key') || req.headers.get('idempotency-key') || '').trim() || undefined;

    if (!methodCode || !payerPhone) {
      return response(400, {
        success: false,
        error: 'MISSING_REQUIRED_FIELDS',
      });
    }

    if (!isPaymentMethodEnabled(methodCode)) {
      return response(400, {
        success: false,
        error: 'METHOD_NOT_ENABLED',
        message: `Payment method ${methodCode} is not enabled in this environment.`,
      });
    }

    // Server-authoritative platform switch check: refuse disabled payment methods
    const { data: opSwitchRow } = await adminClient
      .from('platform_operational_settings')
      .select('disabled_payment_methods')
      .eq('id', true)
      .maybeSingle();

    const disabledMethods: string[] = Array.isArray(opSwitchRow?.disabled_payment_methods)
      ? opSwitchRow.disabled_payment_methods.map((m: string) => String(m).toUpperCase())
      : [];
    const normalizedMethod = String(methodCode).toUpperCase();
    const methodLabelMap: Record<string, string> = {
      MPESA: 'M-Pesa',
      MIXX_BY_YAS: 'Mixx by Yas',
      AIRTEL_MONEY: 'Airtel Money',
      HALOPESA: 'HaloPesa',
      CARD: 'Card',
      CRDB: 'CRDB',
      NMB: 'NMB',
    };
    if (disabledMethods.includes(normalizedMethod)) {
      const label = methodLabelMap[normalizedMethod] || normalizedMethod;
      return response(503, {
        success: false,
        error: 'PAYMENT_METHOD_DISABLED',
        methodCode: normalizedMethod,
        message: `${label} is temporarily unavailable. Please use another payment method.`,
        message_sw: `${label} haifanyi kazi kwa sasa, tumia njia nyingine.`,
      });
    }

    if (
      (body as any).pin ||
      (body as any).mpesaPin ||
      (body as any).mpesa_pin ||
      (body as any).user_pin ||
      (body as any).paymentPin
    ) {
      return response(400, {
        success: false,
        error: 'PIN_PROHIBITED',
        message: 'MloHub never accepts or handles mobile money PINs. Never submit PIN to MloHub servers.',
      });
    }

    if (methodCode === 'CASH_ON_DELIVERY') {
      return response(400, {
        success: false,
        error: 'CASH_NOT_GATEWAY_PAYMENT',
      });
    }

    const isCommissionSettlement =
      String((body as any).payment_type || '').toUpperCase() === 'COMMISSION_SETTLEMENT';
    const commissionRestaurantId = String((body as any).restaurant_id || '').trim();
    const commissionAmountTzs = Math.round(Number((body as any).amount_tzs || 0));
    const supersedePending = Boolean((body as any).supersede_pending);

    const targetCount = [
      Boolean(orderId),
      Boolean(reservationId),
      Boolean(customMealRequestId && quoteId),
      Boolean(isCommissionSettlement && commissionRestaurantId),
    ].filter(Boolean).length;

    if (targetCount !== 1) {
      return response(400, {
        success: false,
        error: 'EXACTLY_ONE_PAYMENT_TARGET_REQUIRED',
      });
    }

    const targetId =
      orderId ||
      reservationId ||
      (quoteId ? `${customMealRequestId}:${quoteId}` : customMealRequestId) ||
      'unknown';

    // Rate limit 2: Target limit - target:<targetId>:create-payment (max 4 hits / 300s)
    const targetRateLimit = await enforceRateLimit(adminClient, {
      key: `target:${targetId}:create-payment`,
      action: 'CREATE_PAYMENT',
      maxHits: 4,
      windowSeconds: 300,
      ipAddress: clientIp,
      identifier: targetId,
      failClosed: true,
    });

    if (!targetRateLimit.allowed) {
      const retryAfter = Math.max(
        1,
        Math.ceil((targetRateLimit.resetAt.getTime() - Date.now()) / 1000)
      );
      return new Response(
        JSON.stringify({
          success: false,
          error: 'RATE_LIMIT_EXCEEDED',
          message:
            'Too many payment attempts for this order. Please wait a few minutes before trying again.',
        }),
        {
          status: 429,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
            'Retry-After': String(retryAfter),
          },
        }
      );
    }

    let restaurantId = '';
    let restaurantName = '';
    let amountTzs = 0;
    let commissionBaseTzs = 0;

    if (orderId) {
      const {
        data: order,
        error,
      } = await adminClient
        .from('orders')
        .select(
          `
          id,
          user_id,
          restaurant_id,
          total_tzs,
          subtotal_tzs,
          payment_status,
          restaurants(name)
        `
        )
        .eq('id', orderId)
        .eq('user_id', user.id)
        .single();

      if (error || !order) {
        return response(404, {
          success: false,
          error: 'ORDER_NOT_FOUND',
        });
      }

      if (
        order.payment_status === 'SUCCESS' ||
        order.payment_status === 'REFUNDED'
      ) {
        return response(409, {
          success: false,
          error: 'ORDER_ALREADY_FINALIZED',
        });
      }

      restaurantId = order.restaurant_id;
      restaurantName = (order.restaurants as any)?.name || '';
      amountTzs = Number(order.total_tzs);
      commissionBaseTzs = Number(order.subtotal_tzs);
    }

    if (reservationId) {
      const {
        data: reservation,
        error,
      } = await adminClient
        .from('reservations')
        .select(
          `
          id,
          user_id,
          restaurant_id,
          deposit_amount_tzs,
          is_deposit_paid,
          restaurants(name)
        `
        )
        .eq('id', reservationId)
        .eq('user_id', user.id)
        .single();

      if (error || !reservation) {
        return response(404, {
          success: false,
          error: 'RESERVATION_NOT_FOUND',
        });
      }

      if (reservation.is_deposit_paid) {
        return response(409, {
          success: false,
          error: 'RESERVATION_ALREADY_PAID',
        });
      }

      amountTzs = Number(reservation.deposit_amount_tzs || 0);
      if (amountTzs <= 0) {
        return response(409, {
          success: false,
          error: 'RESERVATION_DEPOSIT_NOT_CONFIGURED',
        });
      }

      restaurantId = reservation.restaurant_id;
      restaurantName = (reservation.restaurants as any)?.name || '';
      commissionBaseTzs = 0;
    }

    if (customMealRequestId && quoteId) {
      const {
        data: request,
        error: requestError,
      } = await adminClient
        .from('custom_meal_requests')
        .select(
          `
          id,
          user_id,
          accepted_quote_id,
          locked_quote_snapshot
        `
        )
        .eq('id', customMealRequestId)
        .eq('user_id', user.id)
        .single();

      if (requestError || !request) {
        return response(404, {
          success: false,
          error: 'CUSTOM_MEAL_NOT_FOUND',
        });
      }

      if (
        request.accepted_quote_id !== quoteId
      ) {
        return response(409, {
          success: false,
          error: 'QUOTE_NOT_ACCEPTED',
        });
      }

      const {
        data: quote,
        error: quoteError,
      } = await adminClient
        .from('restaurant_quotes')
        .select(
          `
          id,
          request_id,
          restaurant_id,
          quoted_price_tzs,
          status,
          restaurants(name)
        `
        )
        .eq('id', quoteId)
        .eq(
          'request_id',
          customMealRequestId
        )
        .single();

      if (
        quoteError ||
        !quote ||
        quote.status !== 'ACCEPTED'
      ) {
        return response(409, {
          success: false,
          error: 'QUOTE_NOT_PAYABLE',
        });
      }

      // Canonical price: prioritize locked snapshot grand total, fallback to quoted_price_tzs
      const lockedTotal = (request.locked_quote_snapshot as any)?.grand_total_tzs;
      const lockedSubtotal = (request.locked_quote_snapshot as any)?.subtotal_tzs;

      amountTzs = Number(lockedTotal || quote.quoted_price_tzs);
      commissionBaseTzs = Number(lockedSubtotal || quote.quoted_price_tzs);
      restaurantId = quote.restaurant_id;
      restaurantName = (quote.restaurants as any)?.name || '';
    } else if (isCommissionSettlement && commissionRestaurantId) {
      const { data: canView, error: permErr } = await adminClient.rpc(
        '_caller_can_view_restaurant_finance',
        { p_restaurant_id: commissionRestaurantId, p_uid: user.id }
      );
      if (permErr || !canView) {
        return response(403, {
          success: false,
          error: 'FINANCE_ACCESS_REQUIRED',
          message: 'Only restaurant finance members or admins can pay MloHub commission balances.',
        });
      }
      if (!Number.isFinite(commissionAmountTzs) || commissionAmountTzs <= 0) {
        return response(400, {
          success: false,
          error: 'INVALID_COMMISSION_AMOUNT',
        });
      }
      const { data: restRow, error: restErr } = await adminClient
        .from('restaurants')
        .select('id, name')
        .eq('id', commissionRestaurantId)
        .single();
      if (restErr || !restRow) {
        return response(404, { success: false, error: 'RESTAURANT_NOT_FOUND' });
      }
      paymentType = 'COMMISSION_SETTLEMENT';
      amountTzs = commissionAmountTzs;
      commissionBaseTzs = 0;
      restaurantId = restRow.id;
      restaurantName = restRow.name || '';
    }

    if (
      !restaurantId ||
      !Number.isFinite(amountTzs) ||
      amountTzs <= 0
    ) {
      return response(400, {
        success: false,
        error: 'INVALID_AUTHORITATIVE_AMOUNT',
      });
    }

    if (idempotencyKey) {
      let existingQuery = adminClient
        .from('payments')
        .select('*')
        .eq('user_id', user.id)
        .eq('idempotency_key', idempotencyKey);

      if (orderId) {
        existingQuery = existingQuery.eq('order_id', orderId);
      } else if (reservationId) {
        existingQuery = existingQuery.eq('reservation_id', reservationId);
      } else if (customMealRequestId) {
        existingQuery = existingQuery.eq('custom_meal_request_id', customMealRequestId);
      }

      const { data: existing } = await existingQuery.maybeSingle();

      if (existing) {
        const existingStatus = String(existing.status || '').toUpperCase();
        if (existingStatus === 'FAILED' || existingStatus === 'CANCELLED') {
          return response(409, {
            success: false,
            error: 'PAYMENT_ATTEMPT_TERMINAL',
            paymentId: existing.id,
            status: existing.status,
            message: 'This payment attempt has ended. Start a new payment attempt.',
          });
        }
        return response(200, {
          success: true,
          paymentId: existing.id,
          providerReference: existing.provider_reference,
          merchantReference: existing.merchant_reference,
          status: existing.status,
          amountTzs: existing.amount_tzs,
        });
      }
    }

    // Refuse second payment for an order that already has an active PENDING or SUCCESS payment
    if (orderId) {
      const { data: activeOrderPayment } = await adminClient
        .from('payments')
        .select('*')
        .eq('order_id', orderId)
        .eq('user_id', user.id)
        .in('status', ['PENDING', 'SUCCESS'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (activeOrderPayment) {
        if (activeOrderPayment.status === 'SUCCESS') {
          console.log(`[create-payment] Order ${orderId} already completed with payment ${activeOrderPayment.id}.`);
          return response(200, {
            success: true,
            paymentId: activeOrderPayment.id,
            providerReference: activeOrderPayment.provider_reference,
            merchantReference: activeOrderPayment.merchant_reference,
            status: 'SUCCESS',
            amountTzs: activeOrderPayment.amount_tzs,
            message: 'Order payment has already been completed.',
          });
        }

        // Handle stuck pending payments
        const paymentAgeMs = Date.now() - new Date(activeOrderPayment.created_at || activeOrderPayment.updated_at || 0).getTime();
        const TEN_MINUTES_MS = 10 * 60 * 1000;
        const THIRTY_MINUTES_MS = 30 * 60 * 1000;

        // Handle supersede_pending (from "Send again", "Try again", or "Pay another way")
        if (supersedePending) {
          const supRes = await resolveSupersedePendingPayment({
            activeOrderPayment,
            requestedMethodCode: methodCode,
            queryGatewayStatus: async (providerName, providerReference, merchantReference) => {
              const gateway = PaymentGatewayFactory.getGateway(providerName as any);
              return await gateway.queryStatus(providerReference, merchantReference);
            },
            confirmPaidPayment: async (payment, providerName, gatewayReference, rawResponse) => {
              const { data: rpcData, error: rpcErr } = await adminClient.rpc('confirm_payment_webhook_rpc', {
                p_merchant_reference: payment.merchant_reference,
                p_gateway_reference: gatewayReference,
                p_provider: providerName,
                p_collected_amount: payment.amount_tzs,
                p_event_id: `supersede_recovery_${payment.id}`,
                p_raw_payload: {
                  source: 'create-payment-supersede-recovery',
                  providerStatus: rawResponse,
                },
              });
              if (rpcErr || rpcData?.success === false) {
                return { ok: false, error: rpcErr?.message || rpcData?.error || 'CONFIRMATION_FAILED' };
              }
              return { ok: true };
            },
            expirePendingPayment: async (paymentIdToExpire, reason) => {
              await adminClient
                .from('payments')
                .update({
                  status: 'EXPIRED',
                  failure_reason: reason,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', paymentIdToExpire)
                .eq('status', 'PENDING');
            },
          });

          if (supRes.action === 'RESPOND' && supRes.statusCode && supRes.body) {
            return response(supRes.statusCode, supRes.body);
          }
        } else if (paymentAgeMs > TEN_MINUTES_MS) {
          console.log(`[create-payment] Found stuck pending payment ${activeOrderPayment.id} (age: ${Math.round(paymentAgeMs / 1000)}s). Querying gateway status...`);
          const providerName = String(activeOrderPayment.provider || 'selcom').toLowerCase();
          let providerStatus: any;
          try {
            const gateway = PaymentGatewayFactory.getGateway(providerName as any);
            providerStatus = await gateway.queryStatus(
              activeOrderPayment.provider_reference || '',
              activeOrderPayment.merchant_reference || ''
            );
          } catch (err) {
            console.warn(`[create-payment] Gateway unreachable for stuck payment ${activeOrderPayment.id}:`, err);
            // Do NOT expire. Return GATEWAY_UNAVAILABLE
            return response(503, {
              success: false,
              error: 'GATEWAY_UNAVAILABLE',
              message: 'Payment gateway is temporarily unavailable. Please try again in a minute.',
            });
          }

          const gwStatus = String(providerStatus?.status || '').toUpperCase();
          const gwAmount = Number(providerStatus?.amountTzs ?? providerStatus?.amount ?? 0);
          const expectedAmount = Number(activeOrderPayment.amount_tzs);

          if (gwStatus === 'PAID' || gwStatus === 'SUCCESS' || gwStatus === 'COMPLETED') {
            if (gwAmount > 0 && gwAmount !== expectedAmount) {
              console.warn(`[create-payment] Stuck payment ${activeOrderPayment.id} PAID but amount mismatch (expected ${expectedAmount}, got ${gwAmount}). Leaving active for review.`);
              await adminClient.from('payment_review_cases').insert({
                payment_id: activeOrderPayment.id,
                order_id: activeOrderPayment.order_id,
                reason: 'AMOUNT_MISMATCH',
                amount_tzs: gwAmount,
                status: 'OPEN',
              });

              return response(409, {
                success: false,
                error: 'PAYMENT_NEEDS_REVIEW',
                message: 'Payment received with unexpected amount and requires administrative review.',
              });
            }

            console.log(`[create-payment] Stuck pending payment ${activeOrderPayment.id} was actually PAID at gateway. Confirming payment.`);
            const { data: rpcData, error: rpcErr } = await adminClient.rpc('confirm_payment_webhook_rpc', {
              p_merchant_reference: activeOrderPayment.merchant_reference,
              p_gateway_reference: providerStatus.gatewayReference || activeOrderPayment.provider_reference,
              p_provider: providerName,
              p_collected_amount: activeOrderPayment.amount_tzs,
              p_event_id: `stuck_recovery_${activeOrderPayment.id}`,
              p_raw_payload: {
                source: 'create-payment-stuck-recovery',
                providerStatus: providerStatus.rawResponse || providerStatus,
              },
            });

            if (rpcErr || rpcData?.success === false) {
              console.error(`[create-payment] confirm_payment_webhook_rpc failed for stuck payment ${activeOrderPayment.id}:`, rpcErr || rpcData?.error);
              return response(500, {
                success: false,
                error: rpcErr?.message || rpcData?.error || 'CONFIRMATION_FAILED',
                message: 'Failed to confirm existing completed payment.',
              });
            }

            return response(200, {
              success: true,
              paymentId: activeOrderPayment.id,
              providerReference: activeOrderPayment.provider_reference,
              merchantReference: activeOrderPayment.merchant_reference,
              status: 'SUCCESS',
              amountTzs: activeOrderPayment.amount_tzs,
              message: 'Order payment has already been completed.',
            });
          } else if (gwStatus === 'PENDING' || gwStatus === 'PROCESSING') {
            if (paymentAgeMs > THIRTY_MINUTES_MS) {
              console.log(`[create-payment] Stuck payment ${activeOrderPayment.id} has been PENDING for >30m (${Math.round(paymentAgeMs / 1000)}s). Marking EXPIRED and allowing new payment.`);
              await adminClient
                .from('payments')
                .update({
                  status: 'EXPIRED',
                  failure_reason: 'Payment expired after 30 minutes without approval.',
                  updated_at: new Date().toISOString(),
                })
                .eq('id', activeOrderPayment.id)
                .eq('status', 'PENDING');
              // Expired! Allow new payment creation to proceed.
            } else {
              console.log(`[create-payment] Stuck payment ${activeOrderPayment.id} is still PENDING at gateway (${Math.round(paymentAgeMs / 1000)}s old). Keeping PENDING.`);
              return response(200, {
                success: true,
                paymentId: activeOrderPayment.id,
                providerReference: activeOrderPayment.provider_reference,
                merchantReference: activeOrderPayment.merchant_reference,
                status: 'PENDING',
                amountTzs: activeOrderPayment.amount_tzs,
                ussdPrompt: activeOrderPayment.ussd_push_initiated
                  ? `USSD push prompt sent to ${activeOrderPayment.phone_number}. Enter PIN on your phone.`
                  : null,
                message: 'Approve the request on your phone',
              });
            }
          } else {
            console.log(`[create-payment] Stuck payment ${activeOrderPayment.id} gateway status is ${gwStatus || 'FAILED/NOT_FOUND'}. Marking EXPIRED and allowing new payment.`);
            await adminClient
              .from('payments')
              .update({
                status: 'EXPIRED',
                failure_reason: `Gateway reported ${gwStatus || 'NOT_FOUND'}. Payment expired to allow new attempt.`,
                updated_at: new Date().toISOString(),
              })
              .eq('id', activeOrderPayment.id)
              .eq('status', 'PENDING');
            // Expired! Allow new payment creation to proceed.
          }
        } else {
          // Fresh pending payment (under 10 minutes): return existing active attempt
          console.log(`[create-payment] Active pending payment ${activeOrderPayment.id} is fresh (${Math.round(paymentAgeMs / 1000)}s old). Reusing it.`);
          return response(200, {
            success: true,
            paymentId: activeOrderPayment.id,
            providerReference: activeOrderPayment.provider_reference,
            merchantReference: activeOrderPayment.merchant_reference,
            status: activeOrderPayment.status,
            amountTzs: activeOrderPayment.amount_tzs,
            ussdPrompt: activeOrderPayment.ussd_push_initiated
              ? `USSD push prompt sent to ${activeOrderPayment.phone_number}. Enter PIN on your phone.`
              : null,
            message: 'An active payment attempt is already pending for this order.',
          });
        }
      }
    }

    // Authoritative platform commission rate from platform_financial_settings
    let commissionRate = 0.10;
    const { data: finSettings } = await adminClient
      .from('platform_financial_settings')
      .select('default_commission_basis_points')
      .eq('id', true)
      .maybeSingle();

    if (finSettings && finSettings.default_commission_basis_points != null) {
      commissionRate = Number(finSettings.default_commission_basis_points) / 10000.0;
    }

    const platformCommissionTzs = Math.round(
      commissionBaseTzs * commissionRate
    );
    const netRestaurantPayoutTzs = Math.max(
      0,
      commissionBaseTzs - platformCommissionTzs
    );

    const paymentId = `pay_${crypto.randomUUID()}`;
    const merchantReference = `MH${Date.now()
      .toString()
      .slice(-10)}${Math.floor(
      Math.random() * 90 + 10
    )}`;

    const {
      error: insertError,
    } = await adminClient
      .from('payments')
      .insert({
        id: paymentId,
        order_id: orderId || null,
        reservation_id: reservationId || null,
        custom_meal_request_id: customMealRequestId || null,
        quote_id: quoteId || null,
        user_id: user.id,
        restaurant_id: restaurantId,
        amount_tzs: amountTzs,
        platform_commission_tzs: platformCommissionTzs,
        net_restaurant_payout_tzs: netRestaurantPayoutTzs,
        payment_method: dbPaymentMethod(methodCode),
        method_code: methodCode,
        payment_type: paymentType,
        phone_number: payerPhone,
        status: 'PENDING',
        merchant_reference: merchantReference,
        idempotency_key: idempotencyKey || null,
        metadata: {
          commission_rate_snapshot: commissionRate,
          restaurant_name: restaurantName,
        },
      });

    if (insertError) {
      if ((insertError as any)?.code === '23505' && idempotencyKey) {
        const { data: raceExisting } = await adminClient.from('payments').select('*').eq('user_id', user.id).eq('idempotency_key', idempotencyKey).maybeSingle();
        if (raceExisting) {
          return response(200, {
            success: true,
            idempotentReplay: true,
            paymentId: raceExisting.id,
            providerReference: raceExisting.provider_reference,
            merchantReference: raceExisting.merchant_reference,
            status: raceExisting.status,
            amountTzs: raceExisting.amount_tzs,
          });
        }
      }
      console.error(insertError);
      return response(500, {
        success: false,
        error: 'PAYMENT_RECORD_CREATE_FAILED',
      });
    }

    const gateway = PaymentGatewayFactory.getGateway();
    const gatewayResult = await gateway.initiateUssdPush({
      amount: amountTzs,
      currency: 'TZS',
      orderReference: merchantReference,
      phoneNumber: payerPhone,
      methodCode,
      paymentType,
      description: `MloHub ${restaurantName}`.slice(
        0,
        100
      ),
      metadata: {
        paymentId,
      },
    });

    if (!gatewayResult.success) {
      await adminClient
        .from('payments')
        .update({
          status: 'FAILED',
          failed_at: new Date().toISOString(),
          failure_reason: gatewayResult.error || 'Gateway initiation failed',
        })
        .eq('id', paymentId);

      await adminClient
        .from('payment_events')
        .insert({
          payment_id: paymentId,
          event_id: `init_fail_${crypto.randomUUID()}`,
          event_type: 'PAYMENT_INITIATION_FAILED',
          provider: gatewayResult.provider,
          status: 'FAILED',
          amount_tzs: amountTzs,
          merchant_reference: merchantReference,
          provider_reference: gatewayResult.gatewayReference || null,
          actor_type: 'SYSTEM',
        });

      return response(502, {
        success: false,
        paymentId,
        error: 'GATEWAY_INITIATION_FAILED',
        message: gatewayResult.error || 'Unable to initiate payment.',
      });
    }

    await adminClient
      .from('payments')
      .update({
        provider: gatewayResult.provider.toUpperCase(),
        provider_reference: gatewayResult.gatewayReference,
        provider_transaction_id: gatewayResult.gatewayReference,
      })
      .eq('id', paymentId);

    await adminClient
      .from('payment_events')
      .insert({
        payment_id: paymentId,
        event_id: `init_${crypto.randomUUID()}`,
        event_type: 'PAYMENT_INITIATED',
        provider: gatewayResult.provider,
        status: 'PENDING',
        amount_tzs: amountTzs,
        merchant_reference: merchantReference,
        provider_reference: gatewayResult.gatewayReference,
        actor_type: 'CUSTOMER',
        actor_id: user.id,
      });

    return response(200, {
      success: true,
      paymentId,
      provider: gatewayResult.provider,
      providerReference: gatewayResult.gatewayReference,
      merchantReference,
      status: 'PENDING',
      amountTzs,
      carrierName: gatewayResult.carrierName,
      ussdCode: gatewayResult.ussdCode,
      carrierPromptText: gatewayResult.carrierPromptText,
      expiresAt: gatewayResult.expiresAt,
    });
  } catch (error) {
    console.error(error);
    return response(500, {
      success: false,
      error: 'INTERNAL_SERVER_ERROR',
    });
  }
}));
