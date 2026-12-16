import { useState, useEffect } from 'react';
import { serverNow } from '../utils/eatTime';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { formatBranchUnavailableMessage } from '../utils/branchOrderErrors';

export interface BranchAvailabilityState {
  isChecking: boolean;
  isUnavailable: boolean;
  unavailableMessage: string | null;
}

export function useBranchAvailabilityCheck(params: {
  visible: boolean;
  branchId?: string | null;
  restaurantName?: string | null;
  fulfillmentType?: string;
  language: 'en' | 'sw';
}): BranchAvailabilityState {
  const { visible, branchId, restaurantName, fulfillmentType = 'Delivery', language } = params;
  const [isChecking, setIsChecking] = useState(false);
  const [unavailableCode, setUnavailableCode] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!visible || !branchId || !isSupabaseConfigured()) {
      setUnavailableCode(null);
      return;
    }

    const check = async () => {
      setIsChecking(true);
      try {
        const { data: branch } = await supabase
          .from('restaurant_branches')
          .select('is_active, operational_mode, paused_until')
          .eq('id', branchId)
          .maybeSingle();

        if (!active) return;

        if (!branch || branch.is_active === false) {
          setUnavailableCode('BRANCH_NOT_ACCEPTING_ORDERS');
          return;
        }

        const mode = String(branch.operational_mode || 'OPEN').toUpperCase();
        const pausedUntilMs = branch.paused_until ? new Date(branch.paused_until).getTime() : null;
        const isPausedActive =
          mode === 'PAUSED' && (pausedUntilMs === null || pausedUntilMs > serverNow());

        if (mode === 'CLOSED' || isPausedActive) {
          setUnavailableCode('BRANCH_NOT_ACCEPTING_ORDERS');
          return;
        }

        const { data: withinHours, error: hoursErr } = await supabase.rpc(
          'is_branch_within_opening_hours',
          {
            p_branch_id: branchId,
            p_fulfillment_type: fulfillmentType,
          }
        );

        if (!active) return;

        if (!hoursErr && withinHours === false) {
          setUnavailableCode('BRANCH_CLOSED_NOW');
          return;
        }

        setUnavailableCode(null);
      } catch {
        // Fail open on transient read errors; create_order_secure remains authoritative on submit
        if (active) setUnavailableCode(null);
      } finally {
        if (active) setIsChecking(false);
      }
    };

    void check();
    return () => {
      active = false;
    };
  }, [visible, branchId, fulfillmentType]);

  const unavailableMessage = unavailableCode
    ? formatBranchUnavailableMessage({
        restaurantName,
        language,
        errorCode: unavailableCode,
      })
    : null;

  return {
    isChecking,
    isUnavailable: Boolean(unavailableCode),
    unavailableMessage,
  };
}
