-- ============================================================================
-- P5-1: Replace admin role checks in active RLS policies with
--       public.has_admin_permission(<permission>) by command (SELECT vs write).
-- ============================================================================

-- Source: 20260916000003_stage3_security_hardening.sql | cmd: SELECT -> permission: audit.view
DROP POLICY IF EXISTS "Audit logs read policy" ON public.audit_logs;
CREATE POLICY "Audit logs read policy" ON public.audit_logs
    FOR SELECT USING (public.has_admin_permission('audit.view'));

-- Source: 20260908000001_mlohub_core_schema.sql | cmd: SELECT -> permission: audit.view
DROP POLICY IF EXISTS "Only Admins can view audit logs" ON public.audit_logs;
CREATE POLICY "Only Admins can view audit logs" ON public.audit_logs
    FOR SELECT USING (public.has_admin_permission('audit.view'));

-- Source: 20260918000006_pack4f_restaurant_operations.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "Staff manage branch delivery zones" ON public.branch_delivery_zones;
CREATE POLICY "Staff manage branch delivery zones"
    ON public.branch_delivery_zones FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.restaurant_branches rb
            JOIN public.restaurant_members rm ON rm.restaurant_id = rb.restaurant_id
            WHERE rb.id = branch_delivery_zones.branch_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = true
              AND (rm.role IN ('OWNER', 'MANAGER') OR 'MANAGE_OPERATIONS' = ANY(rm.permissions))
        ) OR public.has_admin_permission('ops.act')
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.restaurant_branches rb
            JOIN public.restaurant_members rm ON rm.restaurant_id = rb.restaurant_id
            WHERE rb.id = branch_delivery_zones.branch_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = true
              AND (rm.role IN ('OWNER', 'MANAGER') OR 'MANAGE_OPERATIONS' = ANY(rm.permissions))
        ) OR public.has_admin_permission('ops.act')
    );

-- Source: 20261213000001_p3_1_portal_fast_realtime_presence.sql | cmd: INSERT -> permission: ops.act
DROP POLICY IF EXISTS "branch_device_sessions_insert" ON public.branch_device_sessions;
CREATE POLICY branch_device_sessions_insert
    ON public.branch_device_sessions
    FOR INSERT
    TO authenticated
    WITH CHECK (
        user_id = auth.uid()
        AND (public.has_admin_permission('ops.act') OR public.is_restaurant_member(restaurant_id))
    );

-- Source: 20261213000001_p3_1_portal_fast_realtime_presence.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "branch_device_sessions_select" ON public.branch_device_sessions;
CREATE POLICY branch_device_sessions_select
    ON public.branch_device_sessions
    FOR SELECT
    TO authenticated
    USING (
        public.has_admin_permission('ops.view')
        OR public.is_restaurant_member(restaurant_id)
    );

-- Source: 20261213000001_p3_1_portal_fast_realtime_presence.sql | cmd: UPDATE -> permission: ops.act
DROP POLICY IF EXISTS "branch_device_sessions_update" ON public.branch_device_sessions;
CREATE POLICY branch_device_sessions_update
    ON public.branch_device_sessions
    FOR UPDATE
    TO authenticated
    USING (
        user_id = auth.uid()
        AND (public.has_admin_permission('ops.act') OR public.is_restaurant_member(restaurant_id))
    )
    WITH CHECK (
        user_id = auth.uid()
        AND (public.has_admin_permission('ops.act') OR public.is_restaurant_member(restaurant_id))
    );

-- Source: 20260916000002_stage2_data_layer.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "Restaurant members can manage branch menu items" ON public.branch_menu_items;
CREATE POLICY "Restaurant members can manage branch menu items"
ON public.branch_menu_items FOR ALL
TO authenticated
USING (
    public.has_admin_permission('ops.act') OR EXISTS (
        SELECT 1 FROM public.restaurant_branches b
        JOIN public.restaurant_members m ON m.restaurant_id = b.restaurant_id
        WHERE b.id = public.branch_menu_items.branch_id
          AND m.user_id = auth.uid()
          AND m.is_active = TRUE
    )
);

-- Source: 20260918000006_pack4f_restaurant_operations.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "Staff manage branch operating hours" ON public.branch_operating_hours;
CREATE POLICY "Staff manage branch operating hours"
    ON public.branch_operating_hours FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.restaurant_branches rb
            JOIN public.restaurant_members rm ON rm.restaurant_id = rb.restaurant_id
            WHERE rb.id = branch_operating_hours.branch_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = true
              AND (rm.role IN ('OWNER', 'MANAGER') OR 'MANAGE_OPERATIONS' = ANY(rm.permissions))
        ) OR public.has_admin_permission('ops.act')
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.restaurant_branches rb
            JOIN public.restaurant_members rm ON rm.restaurant_id = rb.restaurant_id
            WHERE rb.id = branch_operating_hours.branch_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = true
              AND (rm.role IN ('OWNER', 'MANAGER') OR 'MANAGE_OPERATIONS' = ANY(rm.permissions))
        ) OR public.has_admin_permission('ops.act')
    );

-- Source: 20260918000006_pack4f_restaurant_operations.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "Staff manage branch schedule overrides" ON public.branch_schedule_overrides;
CREATE POLICY "Staff manage branch schedule overrides"
    ON public.branch_schedule_overrides FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.restaurant_branches rb
            JOIN public.restaurant_members rm ON rm.restaurant_id = rb.restaurant_id
            WHERE rb.id = branch_schedule_overrides.branch_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = true
              AND (rm.role IN ('OWNER', 'MANAGER') OR 'MANAGE_OPERATIONS' = ANY(rm.permissions))
        ) OR public.has_admin_permission('ops.act')
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.restaurant_branches rb
            JOIN public.restaurant_members rm ON rm.restaurant_id = rb.restaurant_id
            WHERE rb.id = branch_schedule_overrides.branch_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = true
              AND (rm.role IN ('OWNER', 'MANAGER') OR 'MANAGE_OPERATIONS' = ANY(rm.permissions))
        ) OR public.has_admin_permission('ops.act')
    );

-- Source: 20261211000012_reliability_idempotency_errors_zones_indexes.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Admins read client error events" ON public.client_error_events;
CREATE POLICY "Admins read client error events"
    ON public.client_error_events
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('ops.view'));

-- Source: 20260921000006_custom_meal_privacy_and_direct_write_guards.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Admin reads all delivery details" ON public.custom_meal_delivery_details;
CREATE POLICY "Admin reads all delivery details"
    ON public.custom_meal_delivery_details
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('ops.view'));

-- Source: 20260921000006_custom_meal_privacy_and_direct_write_guards.sql | cmd: UPDATE -> permission: ops.act
DROP POLICY IF EXISTS "Customer updates own delivery details" ON public.custom_meal_delivery_details;
CREATE POLICY "Customer updates own delivery details"
    ON public.custom_meal_delivery_details
    FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id OR public.has_admin_permission('ops.act'))
    WITH CHECK (auth.uid() = user_id OR public.has_admin_permission('ops.act'));

-- Source: 20260918000001_pack4a_custom_meal_workflow.sql | cmd: UPDATE -> permission: ops.act
DROP POLICY IF EXISTS "Restaurants update own invitations" ON public.custom_meal_invitations;
CREATE POLICY "Restaurants update own invitations"
    ON public.custom_meal_invitations FOR UPDATE
    USING (
        public.is_restaurant_member(restaurant_id)
        OR public.has_admin_permission('ops.act')
    );

-- Source: 20260918000001_pack4a_custom_meal_workflow.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Restaurants view own invitations" ON public.custom_meal_invitations;
CREATE POLICY "Restaurants view own invitations"
    ON public.custom_meal_invitations FOR SELECT
    USING (
        public.is_restaurant_member(restaurant_id)
        OR public.has_admin_permission('ops.view')
        OR public.is_custom_meal_request_owner(request_id, auth.uid())
    );

-- Source: 20260918000001_pack4a_custom_meal_workflow.sql | cmd: INSERT -> permission: ops.act
DROP POLICY IF EXISTS "Authorized users send messages" ON public.custom_meal_messages;
CREATE POLICY "Authorized users send messages"
    ON public.custom_meal_messages FOR INSERT
    WITH CHECK (
        (auth.uid() = sender_user_id AND (
            public.has_admin_permission('ops.act')
            OR public.is_restaurant_member(restaurant_id)
            OR public.is_custom_meal_request_owner(request_id, auth.uid())
        ))
        OR public.has_admin_permission('ops.act')
    );

-- Source: 20260918000001_pack4a_custom_meal_workflow.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Private conversation isolation" ON public.custom_meal_messages;
CREATE POLICY "Private conversation isolation"
    ON public.custom_meal_messages FOR SELECT
    USING (
        public.has_admin_permission('ops.view')
        OR public.is_restaurant_member(restaurant_id)
        OR public.is_custom_meal_request_owner(request_id, auth.uid())
    );

-- Source: 20260918000001_pack4a_custom_meal_workflow.sql | cmd: UPDATE -> permission: ops.act
DROP POLICY IF EXISTS "Customers update own requests" ON public.custom_meal_requests;
CREATE POLICY "Customers update own requests"
    ON public.custom_meal_requests FOR UPDATE
    USING (auth.uid() = user_id OR public.has_admin_permission('ops.act'));

-- Source: 20260918000001_pack4a_custom_meal_workflow.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Customers view own requests" ON public.custom_meal_requests;
CREATE POLICY "Customers view own requests"
    ON public.custom_meal_requests FOR SELECT
    USING (
        auth.uid() = user_id
        OR public.has_admin_permission('ops.view')
        OR public.is_invited_restaurant_member(id, auth.uid())
    );

-- Source: 20261214000007_p4_2_cash_on_delivery.sql | cmd: ALL -> permission: support.reply
DROP POLICY IF EXISTS "Admins manage customer_cash_incidents" ON public.customer_cash_incidents;
CREATE POLICY "Admins manage customer_cash_incidents"
    ON public.customer_cash_incidents
    FOR ALL
    TO authenticated
    USING (public.has_admin_permission('support.reply'))
    WITH CHECK (public.has_admin_permission('support.reply'));

-- Source: 20261211000006_money_control_reconciliation_and_refund_tracking.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Admins can view daily money reconciliations" ON public.daily_money_reconciliations;
CREATE POLICY "Admins can view daily money reconciliations"
    ON public.daily_money_reconciliations
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('finance.view'));

-- Source: 20260916000003_stage3_security_hardening.sql | cmd: UPDATE -> permission: moderation.act
DROP POLICY IF EXISTS "Admins manage reports" ON public.data_reports;
CREATE POLICY "Admins manage reports" ON public.data_reports
    FOR UPDATE USING (public.has_admin_permission('moderation.act'));

-- Source: 20260916000003_stage3_security_hardening.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Customers view own reports" ON public.data_reports;
CREATE POLICY "Customers view own reports" ON public.data_reports
    FOR SELECT USING (
        auth.uid() = reporter_user_id
        OR public.is_restaurant_member(auth.uid(), restaurant_id)
        OR public.has_admin_permission('moderation.act')
    );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: ALL -> permission: finance.approve
DROP POLICY IF EXISTS "Admins can manage adjustments" ON public.financial_adjustments;
CREATE POLICY "Admins can manage adjustments"
  ON public.financial_adjustments FOR ALL TO authenticated
  USING (public.has_admin_permission('finance.approve'));

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Restaurant staff can view adjustments" ON public.financial_adjustments;
CREATE POLICY "Restaurant staff can view adjustments"
  ON public.financial_adjustments FOR SELECT TO authenticated
  USING (is_restaurant_member(restaurant_id) OR public.has_admin_permission('finance.view'));

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: INSERT -> permission: finance.approve
DROP POLICY IF EXISTS "Dispute participants can insert evidence" ON public.financial_dispute_evidence;
CREATE POLICY "Dispute participants can insert evidence"
  ON public.financial_dispute_evidence FOR INSERT TO authenticated
  WITH CHECK (
    uploader_id = auth.uid() AND
    EXISTS (
      SELECT 1 FROM public.financial_disputes fd
      WHERE fd.id = financial_dispute_evidence.dispute_id
        AND (fd.customer_user_id = auth.uid() OR is_restaurant_member(fd.restaurant_id) OR public.has_admin_permission('finance.approve'))
    )
  );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Dispute participants can view evidence" ON public.financial_dispute_evidence;
CREATE POLICY "Dispute participants can view evidence"
  ON public.financial_dispute_evidence FOR SELECT TO authenticated
  USING (
    uploader_id = auth.uid() OR
    public.has_admin_permission('finance.view') OR
    EXISTS (
      SELECT 1 FROM public.financial_disputes fd
      WHERE fd.id = financial_dispute_evidence.dispute_id
        AND (fd.customer_user_id = auth.uid() OR is_restaurant_member(fd.restaurant_id))
    )
  );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: ALL -> permission: finance.approve
DROP POLICY IF EXISTS "Admins can manage disputes" ON public.financial_disputes;
CREATE POLICY "Admins can manage disputes"
  ON public.financial_disputes FOR ALL TO authenticated
  USING (public.has_admin_permission('finance.approve'));

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Restaurant staff can view own ledger entries" ON public.financial_ledger_entries;
CREATE POLICY "Restaurant staff can view own ledger entries"
  ON public.financial_ledger_entries FOR SELECT TO authenticated
  USING (
    restaurant_id IS NOT NULL AND (
      is_restaurant_member(restaurant_id) OR
      public.has_admin_permission('finance.view')
    )
  );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Admins can view posting batches" ON public.financial_posting_batches;
CREATE POLICY "Admins can view posting batches"
  ON public.financial_posting_batches FOR SELECT TO authenticated
  USING (public.has_admin_permission('finance.view'));

-- Source: 20261214000017_p4_5_invoicing_tax_fiscal_and_reports.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "p_admin_select_fiscal_receipts" ON public.fiscal_receipts;
CREATE POLICY p_admin_select_fiscal_receipts ON public.fiscal_receipts
    FOR SELECT USING (public.has_admin_permission('finance.view'));

-- Source: 20261212000007_p1_3_search_synonyms_trigram_sorts.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "food_synonyms_admin_manage" ON public.food_synonyms;
CREATE POLICY food_synonyms_admin_manage
    ON public.food_synonyms
    FOR ALL
    TO authenticated
    USING (public.has_admin_permission('ops.act'))
    WITH CHECK (public.has_admin_permission('ops.act'));

-- Source: 20260918000006_pack4f_restaurant_operations.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Staff view kitchen capacity buckets" ON public.kitchen_capacity_buckets;
CREATE POLICY "Staff view kitchen capacity buckets"
    ON public.kitchen_capacity_buckets FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.restaurant_branches rb
            JOIN public.restaurant_members rm ON rm.restaurant_id = rb.restaurant_id
            WHERE rb.id = kitchen_capacity_buckets.branch_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = true
        ) OR public.has_admin_permission('ops.view')
    );

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Admins read manual_payout_batch_items" ON public.manual_payout_batch_items;
CREATE POLICY "Admins read manual_payout_batch_items"
    ON public.manual_payout_batch_items FOR SELECT TO authenticated
    USING (public.has_admin_permission('finance.view'));

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Admins read manual_payout_batches" ON public.manual_payout_batches;
CREATE POLICY "Admins read manual_payout_batches"
    ON public.manual_payout_batches FOR SELECT TO authenticated
    USING (public.has_admin_permission('finance.view'));

-- Source: 20260917000010_stage13_restaurant_onboarding_lifecycle.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Public can view active menu categories" ON public.menu_categories;
CREATE POLICY "Public can view active menu categories"
    ON public.menu_categories FOR SELECT
    USING (
        is_active = TRUE
        OR is_restaurant_member(restaurant_id)
        OR public.has_admin_permission('ops.view')
    );

-- Source: 20260917000010_stage13_restaurant_onboarding_lifecycle.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "Restaurant members can manage menu categories" ON public.menu_categories;
CREATE POLICY "Restaurant members can manage menu categories"
    ON public.menu_categories FOR ALL
    USING (
        is_restaurant_member(restaurant_id)
        OR public.has_admin_permission('ops.act')
    )
    WITH CHECK (
        is_restaurant_member(restaurant_id)
        OR public.has_admin_permission('ops.act')
    );

-- Source: 20260916000003_stage3_security_hardening.sql | cmd: INSERT -> permission: ops.act
DROP POLICY IF EXISTS "Menu items insert policy" ON public.menu_items;
CREATE POLICY "Menu items insert policy" ON public.menu_items
    FOR INSERT WITH CHECK (
        public.has_restaurant_permission(auth.uid(), restaurant_id, 'MANAGE_MENU')
        OR public.has_admin_permission('ops.act')
    );

-- Source: 20260916000003_stage3_security_hardening.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Menu items read policy" ON public.menu_items;
CREATE POLICY "Menu items read policy" ON public.menu_items
    FOR SELECT USING (
        (is_available = TRUE AND is_archived = FALSE)
        OR public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_MENU')
        OR public.has_admin_permission('ops.view')
    );

-- Source: 20260916000003_stage3_security_hardening.sql | cmd: UPDATE -> permission: ops.act
DROP POLICY IF EXISTS "Menu items update policy" ON public.menu_items;
CREATE POLICY "Menu items update policy" ON public.menu_items
    FOR UPDATE USING (
        public.has_restaurant_permission(auth.uid(), restaurant_id, 'MANAGE_MENU')
        OR public.has_admin_permission('ops.act')
    );

-- Source: 20260908000001_mlohub_core_schema.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Public can view available menu items" ON public.menu_items;
CREATE POLICY "Public can view available menu items" ON public.menu_items
    FOR SELECT USING (is_archived = FALSE OR public.is_restaurant_member(restaurant_id) OR public.has_admin_permission('ops.view'));

-- Source: 20260908000001_mlohub_core_schema.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "Restaurant Owners and Admins manage menu" ON public.menu_items;
CREATE POLICY "Restaurant Owners and Admins manage menu" ON public.menu_items
    FOR ALL USING (public.is_restaurant_member(restaurant_id) OR public.has_admin_permission('ops.act'));

-- Source: 20260916000003_stage3_security_hardening.sql | cmd: INSERT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Authorized members and admins create verifications" ON public.menu_verifications;
CREATE POLICY "Authorized members and admins create verifications" ON public.menu_verifications
    FOR INSERT WITH CHECK (
        public.has_admin_permission('restaurants.approve')
        OR (
            verification_source = 'RESTAURANT'
            AND public.has_restaurant_permission(
                auth.uid(),
                (SELECT restaurant_id FROM public.menu_items WHERE id = menu_item_id),
                'VERIFY_MENU'
            )
        )
    );

-- Source: 20260916000002_stage2_data_layer.sql | cmd: INSERT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Authorized verifiers can insert verifications" ON public.menu_verifications;
CREATE POLICY "Authorized verifiers can insert verifications"
ON public.menu_verifications FOR INSERT
TO authenticated
WITH CHECK (
    public.has_admin_permission('restaurants.approve') OR EXISTS (
        SELECT 1 FROM public.restaurant_members m
        WHERE m.restaurant_id = public.menu_verifications.restaurant_id
          AND m.user_id = auth.uid()
          AND m.is_active = TRUE
    )
);

-- Source: 20261123000001_lockdown_direct_order_reservation_writes.sql | cmd: ALL -> permission: finance.approve
DROP POLICY IF EXISTS "Admins can manage fee policies" ON public.merchant_fee_policies;
CREATE POLICY "Admins can manage fee policies"
  ON public.merchant_fee_policies
  FOR ALL
  TO authenticated
  USING (public.has_admin_permission('finance.approve'))
  WITH CHECK (public.has_admin_permission('finance.approve'));

-- Source: 20261123000001_lockdown_direct_order_reservation_writes.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Restaurant members can view own fee policies" ON public.merchant_fee_policies;
CREATE POLICY "Restaurant members can view own fee policies"
  ON public.merchant_fee_policies
  FOR SELECT
  TO authenticated
  USING (
    public.has_admin_permission('finance.view')
    OR (
      restaurant_id IS NOT NULL
      AND public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_FINANCE')
    )
  );

-- Source: 20260928000300_restaurant_finance_payouts_and_analytics.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "p_select_merchant_payout_destinations" ON public.merchant_payout_destinations;
CREATE POLICY p_select_merchant_payout_destinations
  ON public.merchant_payout_destinations FOR SELECT TO authenticated
  USING (
    public.has_admin_permission('finance.view')
    OR EXISTS (
      SELECT 1 FROM public.restaurant_members rm
      WHERE rm.restaurant_id = merchant_payout_destinations.restaurant_id
        AND rm.user_id = auth.uid()
        AND rm.is_active = TRUE
        AND (
            rm.role = 'OWNER'
            OR (rm.role = 'MANAGER' AND (
                'ALL' = ANY(rm.permissions)
                OR 'FINANCE' = ANY(rm.permissions)
                OR 'VIEW_FINANCE' = ANY(rm.permissions)
            ))
        )
    )
  );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: INSERT -> permission: finance.approve
DROP POLICY IF EXISTS "Restaurant owners can create payout destinations" ON public.merchant_payout_destinations;
CREATE POLICY "Restaurant owners can create payout destinations"
  ON public.merchant_payout_destinations FOR INSERT TO authenticated
  WITH CHECK (
    public.has_admin_permission('finance.approve') OR
    EXISTS (
      SELECT 1 FROM public.restaurant_members rm
      WHERE rm.restaurant_id = merchant_payout_destinations.restaurant_id
        AND rm.user_id = auth.uid()
        AND rm.role = 'OWNER'
        AND rm.status = 'ACTIVE'
    )
  );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Restaurant owners can view payout destinations" ON public.merchant_payout_destinations;
CREATE POLICY "Restaurant owners can view payout destinations"
  ON public.merchant_payout_destinations FOR SELECT TO authenticated
  USING (
    public.has_admin_permission('finance.view') OR
    EXISTS (
      SELECT 1 FROM public.restaurant_members rm
      WHERE rm.restaurant_id = merchant_payout_destinations.restaurant_id
        AND rm.user_id = auth.uid()
        AND rm.role = 'OWNER'
        AND rm.status = 'ACTIVE'
    )
  );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: ALL -> permission: finance.approve
DROP POLICY IF EXISTS "Admins can manage payouts" ON public.merchant_payouts;
CREATE POLICY "Admins can manage payouts"
  ON public.merchant_payouts FOR ALL TO authenticated
  USING (public.has_admin_permission('finance.approve'));

-- Source: 20260928000300_restaurant_finance_payouts_and_analytics.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "p_select_merchant_payouts" ON public.merchant_payouts;
CREATE POLICY p_select_merchant_payouts
  ON public.merchant_payouts FOR SELECT TO authenticated
  USING (
    public.has_admin_permission('finance.view')
    OR EXISTS (
      SELECT 1 FROM public.restaurant_members rm
      WHERE rm.restaurant_id = merchant_payouts.restaurant_id
        AND rm.user_id = auth.uid()
        AND rm.is_active = TRUE
        AND (
            rm.role = 'OWNER'
            OR (rm.role = 'MANAGER' AND (
                'ALL' = ANY(rm.permissions)
                OR 'FINANCE' = ANY(rm.permissions)
                OR 'VIEW_FINANCE' = ANY(rm.permissions)
            ))
        )
    )
  );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Restaurant owners can view payouts" ON public.merchant_payouts;
CREATE POLICY "Restaurant owners can view payouts"
  ON public.merchant_payouts FOR SELECT TO authenticated
  USING (
    public.has_admin_permission('finance.view') OR
    EXISTS (
      SELECT 1 FROM public.restaurant_members rm
      WHERE rm.restaurant_id = merchant_payouts.restaurant_id
        AND rm.user_id = auth.uid()
        AND rm.role = 'OWNER'
        AND rm.status = 'ACTIVE'
    )
  );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Restaurant staff can view settlement items" ON public.merchant_settlement_items;
CREATE POLICY "Restaurant staff can view settlement items"
  ON public.merchant_settlement_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.merchant_settlements ms
      WHERE ms.id = merchant_settlement_items.settlement_id
        AND (is_restaurant_member(ms.restaurant_id) OR public.has_admin_permission('finance.view'))
    )
  );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: ALL -> permission: finance.approve
DROP POLICY IF EXISTS "Admins can manage settlements" ON public.merchant_settlements;
CREATE POLICY "Admins can manage settlements"
  ON public.merchant_settlements FOR ALL TO authenticated
  USING (public.has_admin_permission('finance.approve'));

-- Source: 20260928000300_restaurant_finance_payouts_and_analytics.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "p_select_merchant_settlements" ON public.merchant_settlements;
CREATE POLICY p_select_merchant_settlements
  ON public.merchant_settlements FOR SELECT TO authenticated
  USING (
    public.has_admin_permission('finance.view')
    OR EXISTS (
      SELECT 1 FROM public.restaurant_members rm
      WHERE rm.restaurant_id = merchant_settlements.restaurant_id
        AND rm.user_id = auth.uid()
        AND rm.is_active = TRUE
        AND (
            rm.role = 'OWNER'
            OR (rm.role = 'MANAGER' AND (
                'ALL' = ANY(rm.permissions)
                OR 'FINANCE' = ANY(rm.permissions)
                OR 'VIEW_FINANCE' = ANY(rm.permissions)
            ))
        )
    )
  );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Restaurant staff can view settlements" ON public.merchant_settlements;
CREATE POLICY "Restaurant staff can view settlements"
  ON public.merchant_settlements FOR SELECT TO authenticated
  USING (is_restaurant_member(restaurant_id) OR public.has_admin_permission('finance.view'));

-- Source: 20261211000013_security_privacy_pdpc_retention_hardening.sql | cmd: ALL -> permission: finance.approve
DROP POLICY IF EXISTS "Admins manage payout proofs" ON storage.objects;
CREATE POLICY "Admins manage payout proofs"
    ON storage.objects
    FOR ALL
    TO authenticated
    USING (bucket_id = 'payout-proofs' AND public.has_admin_permission('finance.approve'))
    WITH CHECK (bucket_id = 'payout-proofs' AND public.has_admin_permission('finance.approve'));

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql | cmd: ALL -> permission: finance.approve
DROP POLICY IF EXISTS "Admins manage payout-proofs" ON storage.objects;
CREATE POLICY "Admins manage payout-proofs"
    ON storage.objects
    FOR ALL
    TO authenticated
    USING (bucket_id = 'payout-proofs' AND public.has_admin_permission('finance.approve'))
    WITH CHECK (bucket_id = 'payout-proofs' AND public.has_admin_permission('finance.approve'));

-- Source: 20260916000003_stage3_security_hardening.sql | cmd: INSERT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Menu photos tenant upload" ON storage.objects;
CREATE POLICY "Menu photos tenant upload" ON storage.objects
    FOR INSERT WITH CHECK (
        bucket_id = 'menu-images'
        AND (
            public.has_restaurant_permission(auth.uid(), (storage.foldername(name))[1], 'MANAGE_MENU')
            OR public.has_admin_permission('restaurants.approve')
        )
    );

-- Source: 20260928000100_restaurant_two_gate_lifecycle.sql | cmd: SELECT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Merchant verification documents are readable by owner or admin" ON storage.objects;
CREATE POLICY "Merchant verification documents are readable by owner or admin"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'merchant-verification' AND
  (
    (storage.foldername(name))[1] = auth.uid()::text OR
    public.has_admin_permission('restaurants.approve')
  )
);

-- Source: 20261130000005_order_issues_safe_cancel_and_photos.sql | cmd: SELECT -> permission: support.view
DROP POLICY IF EXISTS "Order issue photos readable by authorized parties" ON storage.objects;
CREATE POLICY "Order issue photos readable by authorized parties"
ON storage.objects FOR SELECT TO authenticated
USING (
    bucket_id = 'order-issue-photos' AND (
        public.has_admin_permission('support.view') OR
        (storage.foldername(name))[1] = auth.uid()::text OR
        EXISTS (
            SELECT 1 FROM public.order_issues oi
            WHERE oi.photo_path = name
              AND (
                  oi.customer_id = auth.uid() OR
                  public.has_restaurant_permission(auth.uid(), oi.restaurant_id, 'VIEW_ORDERS')
              )
        )
    )
);

-- Source: 20260916000003_stage3_security_hardening.sql | cmd: INSERT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Restaurant banners tenant upload" ON storage.objects;
CREATE POLICY "Restaurant banners tenant upload" ON storage.objects
    FOR INSERT WITH CHECK (
        bucket_id = 'restaurant-images'
        AND (
            public.has_restaurant_permission(auth.uid(), (storage.foldername(name))[1], 'MANAGE_RESTAURANT')
            OR public.has_admin_permission('restaurants.approve')
        )
    );

-- Source: 20261202000011_store_evidence_and_duplicate_checks.sql | cmd: DELETE -> permission: restaurants.approve
DROP POLICY IF EXISTS "Store evidence deletable by owner or admin" ON storage.objects;
CREATE POLICY "Store evidence deletable by owner or admin"
ON storage.objects FOR DELETE TO authenticated
USING (
    bucket_id = 'store-evidence'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.has_admin_permission('restaurants.approve')
    )
);

-- Source: 20261202000011_store_evidence_and_duplicate_checks.sql | cmd: SELECT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Store evidence readable by owner or admin" ON storage.objects;
CREATE POLICY "Store evidence readable by owner or admin"
ON storage.objects FOR SELECT TO authenticated
USING (
    bucket_id = 'store-evidence'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.has_admin_permission('restaurants.approve')
    )
);

-- Source: 20261202000011_store_evidence_and_duplicate_checks.sql | cmd: UPDATE -> permission: restaurants.approve
DROP POLICY IF EXISTS "Store evidence updatable by owner or admin" ON storage.objects;
CREATE POLICY "Store evidence updatable by owner or admin"
ON storage.objects FOR UPDATE TO authenticated
USING (
    bucket_id = 'store-evidence'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.has_admin_permission('restaurants.approve')
    )
)
WITH CHECK (
    bucket_id = 'store-evidence'
    AND (
        (storage.foldername(name))[1] = auth.uid()::text
        OR public.has_admin_permission('restaurants.approve')
    )
);

-- Source: 20260916000003_stage3_security_hardening.sql | cmd: SELECT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Verification documents read restricted" ON storage.objects;
CREATE POLICY "Verification documents read restricted" ON storage.objects
    FOR SELECT USING (
        bucket_id = 'verification-documents'
        AND ((storage.foldername(name))[1] = auth.uid()::text OR public.has_admin_permission('restaurants.approve'))
    );

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Participants can view order financial snapshots" ON public.order_financial_snapshots;
CREATE POLICY "Participants can view order financial snapshots"
  ON public.order_financial_snapshots FOR SELECT TO authenticated
  USING (
    is_restaurant_member(restaurant_id) OR
    public.has_admin_permission('finance.view') OR
    EXISTS (SELECT 1 FROM public.orders o WHERE o.id = order_financial_snapshots.order_id AND o.user_id = auth.uid())
  );

-- Source: 20261130000005_order_issues_safe_cancel_and_photos.sql | cmd: SELECT -> permission: support.view
DROP POLICY IF EXISTS "Admins can read all order issues" ON public.order_issues;
CREATE POLICY "Admins can read all order issues"
ON public.order_issues FOR SELECT TO authenticated
USING (public.has_admin_permission('support.view'));

-- Source: 20260908000001_mlohub_core_schema.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Users and Restaurant Members can view order items" ON public.order_items;
CREATE POLICY "Users and Restaurant Members can view order items" ON public.order_items
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.orders
            WHERE orders.id = order_items.order_id
            AND (orders.user_id = auth.uid() OR public.is_restaurant_member(orders.restaurant_id) OR public.has_admin_permission('ops.view'))
        )
    );

-- Source: 20260917000011_stage14_order_pipeline_authority.sql | cmd: INSERT -> permission: ops.act
DROP POLICY IF EXISTS "Users can insert their order items" ON public.order_items;
CREATE POLICY "Users can insert their order items"
    ON public.order_items FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.orders
            WHERE orders.id = order_items.order_id
            AND (orders.user_id = auth.uid() OR public.has_admin_permission('ops.act'))
        )
    );

-- Source: 20260918000006_pack4f_restaurant_operations.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Users read their order operational events" ON public.order_operational_events;
CREATE POLICY "Users read their order operational events"
    ON public.order_operational_events FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.orders o
            WHERE o.id = order_operational_events.order_id
              AND o.user_id = auth.uid()
        ) OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = order_operational_events.restaurant_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = true
        ) OR public.has_admin_permission('ops.view')
    );

-- Source: 20261212000014_p1_6_declines_reminders_and_replies.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Restaurant staff and admins read order reminders" ON public.order_reminders;
CREATE POLICY "Restaurant staff and admins read order reminders"
    ON public.order_reminders FOR SELECT
    USING (
        public.has_admin_permission('ops.view')
        OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = order_reminders.restaurant_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = TRUE
        )
    );

-- Source: 20261123000001_lockdown_direct_order_reservation_writes.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Orders read policy" ON public.orders;
CREATE POLICY "Orders read policy" ON public.orders
    FOR SELECT
    TO authenticated
    USING (
        auth.uid() = user_id
        OR public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_ORDERS')
        OR public.has_admin_permission('ops.view')
    );

-- Source: 20260908000001_mlohub_core_schema.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Users and Restaurant Members can view orders" ON public.orders;
CREATE POLICY "Users and Restaurant Members can view orders" ON public.orders
    FOR SELECT USING (auth.uid() = user_id OR public.is_restaurant_member(restaurant_id) OR public.has_admin_permission('ops.view'));

-- Source: 20261214000011_p4_3_receipts_preferences_and_refund_notifs.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Admins read all payment_receipts" ON public.payment_receipts;
CREATE POLICY "Admins read all payment_receipts"
    ON public.payment_receipts FOR SELECT TO authenticated
    USING (public.has_admin_permission('finance.view'));

-- Source: 20261122000001_payment_safety_duplicate_prevention.sql | cmd: ALL -> permission: finance.approve
DROP POLICY IF EXISTS "Admins can view and manage payment review cases" ON public.payment_review_cases;
CREATE POLICY "Admins can view and manage payment review cases"
ON public.payment_review_cases
FOR ALL
TO authenticated
USING (public.has_admin_permission('finance.approve'))
WITH CHECK (public.has_admin_permission('finance.approve'));

-- Source: 20260908000001_mlohub_core_schema.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Users and Owners can view their payments" ON public.payments;
CREATE POLICY "Users and Owners can view their payments" ON public.payments
    FOR SELECT USING (auth.uid() = user_id OR public.is_restaurant_member(restaurant_id) OR public.has_admin_permission('finance.view'));

-- Source: 20261214000013_p4_4_manual_payouts_money_out_and_reconcile.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Admins read payout_mode_switch_requests" ON public.payout_mode_switch_requests;
CREATE POLICY "Admins read payout_mode_switch_requests"
    ON public.payout_mode_switch_requests FOR SELECT TO authenticated
    USING (public.has_admin_permission('finance.view'));

-- Source: 20260923000002_admin_announcements_and_intelligence.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Admins can view all announcement receipts" ON public.platform_announcement_receipts;
CREATE POLICY "Admins can view all announcement receipts"
    ON public.platform_announcement_receipts
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('ops.view'));

-- Source: 20260923000001_admin_platform_settings_and_audit.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Admins can read financial settings history" ON public.platform_financial_settings_history;
CREATE POLICY "Admins can read financial settings history" ON public.platform_financial_settings_history
    FOR SELECT TO authenticated
    USING (public.has_admin_permission('finance.view'));

-- Source: 20260923000001_admin_platform_settings_and_audit.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Admins can read financial settings" ON public.platform_financial_settings;
CREATE POLICY "Admins can read financial settings" ON public.platform_financial_settings
    FOR SELECT TO authenticated
    USING (public.has_admin_permission('finance.view'));

-- Source: 20261211000010_platform_switches_incidents_and_system_health.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Admins can read platform incidents" ON public.platform_incidents;
CREATE POLICY "Admins can read platform incidents"
    ON public.platform_incidents
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('ops.view'));

-- Source: 20260923000001_admin_platform_settings_and_audit.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Admins can read operational settings" ON public.platform_operational_settings;
CREATE POLICY "Admins can read operational settings" ON public.platform_operational_settings
    FOR SELECT TO authenticated
    USING (public.has_admin_permission('ops.view'));

-- Source: 20260916000001_auth_profiles_trigger.sql | cmd: UPDATE -> permission: staff.manage
DROP POLICY IF EXISTS "Users can update own safe profile fields" ON public.profiles;
CREATE POLICY "Users can update own safe profile fields" ON public.profiles
    FOR UPDATE USING (auth.uid() = id OR public.has_admin_permission('staff.manage'))
    WITH CHECK (
        -- User cannot escalate their own role, account_type, or status unless admin
        (auth.uid() = id AND 
         role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid()) AND
         account_type = (SELECT p.account_type FROM public.profiles p WHERE p.id = auth.uid()) AND
         status = (SELECT p.status FROM public.profiles p WHERE p.id = auth.uid()))
        OR public.has_admin_permission('staff.manage')
    );

-- Source: 20260908000001_mlohub_core_schema.sql | cmd: UPDATE -> permission: staff.manage
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile" ON public.profiles
    FOR UPDATE USING (auth.uid() = id OR public.has_admin_permission('staff.manage'));

-- Source: 20260916000001_auth_profiles_trigger.sql | cmd: SELECT -> permission: support.view
DROP POLICY IF EXISTS "Users can view own profile or admins view all" ON public.profiles;
CREATE POLICY "Users can view own profile or admins view all" ON public.profiles
    FOR SELECT USING (auth.uid() = id OR public.has_admin_permission('support.view'));

-- Source: 20260908000001_mlohub_core_schema.sql | cmd: SELECT -> permission: support.view
DROP POLICY IF EXISTS "Users can view their own profile" ON public.profiles;
CREATE POLICY "Users can view their own profile" ON public.profiles
    FOR SELECT USING (auth.uid() = id OR public.has_admin_permission('support.view'));

-- Source: 20261214000011_p4_3_receipts_preferences_and_refund_notifs.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Admins read receipt_issue_failures" ON public.receipt_issue_failures;
CREATE POLICY "Admins read receipt_issue_failures"
    ON public.receipt_issue_failures FOR SELECT TO authenticated
    USING (public.has_admin_permission('finance.view'));

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: ALL -> permission: finance.approve
DROP POLICY IF EXISTS "Admins can view reconciliation items" ON public.reconciliation_items;
CREATE POLICY "Admins can view reconciliation items"
  ON public.reconciliation_items FOR ALL TO authenticated
  USING (public.has_admin_permission('finance.approve'));

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: ALL -> permission: finance.approve
DROP POLICY IF EXISTS "Admins can view reconciliation runs" ON public.reconciliation_runs;
CREATE POLICY "Admins can view reconciliation runs"
  ON public.reconciliation_runs FOR ALL TO authenticated
  USING (public.has_admin_permission('finance.approve'));

-- Source: 20260918000003_pack4c_financial_authority.sql | cmd: ALL -> permission: finance.approve
DROP POLICY IF EXISTS "Admins can manage refund requests" ON public.refund_requests;
CREATE POLICY "Admins can manage refund requests"
  ON public.refund_requests FOR ALL TO authenticated
  USING (public.has_admin_permission('finance.approve'));

-- Source: 20260918000002_pack4b_reservation_system.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "Blackouts manageable by managers and owners" ON public.reservation_blackouts;
CREATE POLICY "Blackouts manageable by managers and owners" ON public.reservation_blackouts
  FOR ALL USING (
    public.has_restaurant_permission(auth.uid(), restaurant_id, 'MANAGE_RESERVATIONS')
    OR public.has_admin_permission('ops.act')
  );

-- Source: 20260918000002_pack4b_reservation_system.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Blackouts viewable by restaurant members" ON public.reservation_blackouts;
CREATE POLICY "Blackouts viewable by restaurant members" ON public.reservation_blackouts
  FOR SELECT USING (
    public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_RESERVATIONS')
    OR public.has_admin_permission('ops.view')
  );

-- Source: 20260918000002_pack4b_reservation_system.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Holds viewable by reservation owner or restaurant" ON public.reservation_holds;
CREATE POLICY "Holds viewable by reservation owner or restaurant" ON public.reservation_holds
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.reservations r
      WHERE r.id = reservation_id AND r.user_id = auth.uid()
    )
    OR public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_RESERVATIONS')
    OR public.has_admin_permission('ops.view')
  );

-- Source: 20260918000002_pack4b_reservation_system.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "Settings manageable by managers and owners" ON public.reservation_settings;
CREATE POLICY "Settings manageable by managers and owners" ON public.reservation_settings
  FOR ALL USING (
    public.has_restaurant_permission(auth.uid(), restaurant_id, 'MANAGE_RESERVATIONS')
    OR public.has_admin_permission('ops.act')
  );

-- Source: 20260918000002_pack4b_reservation_system.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Settings viewable by authorized members and admins" ON public.reservation_settings;
CREATE POLICY "Settings viewable by authorized members and admins" ON public.reservation_settings
  FOR SELECT USING (
    public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_RESERVATIONS')
    OR public.has_admin_permission('ops.view')
  );

-- Source: 20260918000002_pack4b_reservation_system.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Allocations viewable by restaurant members" ON public.reservation_table_allocations;
CREATE POLICY "Allocations viewable by restaurant members" ON public.reservation_table_allocations
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.restaurant_branches b
      WHERE b.id = branch_id
        AND (public.has_restaurant_permission(auth.uid(), b.restaurant_id, 'VIEW_RESERVATIONS')
             OR public.has_admin_permission('ops.view'))
    )
  );

-- Source: 20261123000001_lockdown_direct_order_reservation_writes.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Reservations read policy" ON public.reservations;
CREATE POLICY "Reservations read policy" ON public.reservations
    FOR SELECT
    TO authenticated
    USING (
        auth.uid() = user_id
        OR public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_RESERVATIONS')
        OR public.has_admin_permission('ops.view')
    );

-- Source: 20261202000010_restaurant_signup_drafts_and_submit.sql | cmd: DELETE -> permission: restaurants.approve
DROP POLICY IF EXISTS "Admins can delete applications" ON public.restaurant_applications;
CREATE POLICY "Admins can delete applications"
    ON public.restaurant_applications
    FOR DELETE
    TO authenticated
    USING (public.has_admin_permission('restaurants.approve'));

-- Source: 20261202000010_restaurant_signup_drafts_and_submit.sql | cmd: UPDATE -> permission: restaurants.approve
DROP POLICY IF EXISTS "Admins can update applications" ON public.restaurant_applications;
CREATE POLICY "Admins can update applications"
    ON public.restaurant_applications
    FOR UPDATE
    TO authenticated
    USING (public.has_admin_permission('restaurants.approve'))
    WITH CHECK (public.has_admin_permission('restaurants.approve'));

-- Source: 20261202000010_restaurant_signup_drafts_and_submit.sql | cmd: INSERT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Applicants can insert applications" ON public.restaurant_applications;
CREATE POLICY "Applicants can insert applications"
    ON public.restaurant_applications
    FOR INSERT
    TO authenticated
    WITH CHECK (
        (auth.uid() IS NOT NULL AND auth.uid() = applicant_user_id AND status IN ('DRAFT', 'PENDING', 'SUBMITTED'))
        OR public.has_admin_permission('restaurants.approve')
    );

-- Source: 20261202000010_restaurant_signup_drafts_and_submit.sql | cmd: SELECT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Applicants can view their own applications and Admins view all" ON public.restaurant_applications;
CREATE POLICY "Applicants can view their own applications and Admins view all"
    ON public.restaurant_applications
    FOR SELECT
    TO authenticated
    USING (
        auth.uid() = applicant_user_id
        OR public.has_admin_permission('restaurants.approve')
    );

-- Source: 20260916000002_stage2_data_layer.sql | cmd: SELECT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Branches are viewable by everyone" ON public.restaurant_branches;
CREATE POLICY "Branches are viewable by everyone"
ON public.restaurant_branches FOR SELECT
USING (is_active = TRUE OR public.has_admin_permission('restaurants.approve') OR EXISTS (
    SELECT 1 FROM public.restaurant_members m
    WHERE m.restaurant_id = public.restaurant_branches.restaurant_id
      AND m.user_id = auth.uid()
      AND m.is_active = TRUE
));

-- Source: 20260928000600_restaurant_authority_verification_closure.sql | cmd: ALL -> permission: restaurants.approve
DROP POLICY IF EXISTS "Restaurant owners managers and admins manage branches" ON public.restaurant_branches;
CREATE POLICY "Restaurant owners managers and admins manage branches"
ON public.restaurant_branches
FOR ALL
TO authenticated
USING (
    public.has_admin_permission('restaurants.approve')
    OR EXISTS (
        SELECT 1
        FROM public.restaurant_members rm
        WHERE
            rm.restaurant_id =
                restaurant_branches.restaurant_id
            AND rm.user_id = auth.uid()
            AND rm.is_active = TRUE
            AND rm.role IN ('OWNER', 'MANAGER')
    )
)
WITH CHECK (
    public.has_admin_permission('restaurants.approve')
    OR EXISTS (
        SELECT 1
        FROM public.restaurant_members rm
        WHERE
            rm.restaurant_id =
                restaurant_branches.restaurant_id
            AND rm.user_id = auth.uid()
            AND rm.is_active = TRUE
            AND rm.role IN ('OWNER', 'MANAGER')
    )
);

-- Source: 20261214000017_p4_5_invoicing_tax_fiscal_and_reports.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "p_select_commission_invoices" ON public.restaurant_commission_invoices;
CREATE POLICY p_select_commission_invoices ON public.restaurant_commission_invoices
    FOR SELECT USING (
        public.has_admin_permission('finance.view')
        OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = restaurant_commission_invoices.restaurant_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = TRUE
              AND (
                  rm.role = 'OWNER'
                  OR (rm.role = 'MANAGER' AND rm.permissions && ARRAY['ALL', 'FINANCE', 'MANAGE_FINANCE', 'VIEW_FINANCE'])
              )
        )
    );

-- Source: 20260918000001_pack4a_custom_meal_workflow.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Public can view active published restaurant custom meal settings" ON public.restaurant_custom_meal_settings;
CREATE POLICY "Public can view active published restaurant custom meal settings"
    ON public.restaurant_custom_meal_settings FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.restaurants r
            WHERE r.id = restaurant_id AND r.is_published = TRUE AND r.is_active = TRUE
        )
        OR public.is_restaurant_member(restaurant_id)
        OR public.has_admin_permission('ops.view')
    );

-- Source: 20260918000001_pack4a_custom_meal_workflow.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "Restaurant managers can update their custom meal settings" ON public.restaurant_custom_meal_settings;
CREATE POLICY "Restaurant managers can update their custom meal settings"
    ON public.restaurant_custom_meal_settings FOR ALL
    USING (
        public.is_restaurant_member(restaurant_id)
        OR public.has_admin_permission('ops.act')
    );

-- Source: 20261211000009_restaurant_health_score_and_fair_actions.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Admins and owners/managers read restaurant health events" ON public.restaurant_health_events;
CREATE POLICY "Admins and owners/managers read restaurant health events"
    ON public.restaurant_health_events
    FOR SELECT
    TO authenticated
    USING (
        public.has_admin_permission('ops.view')
        OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = restaurant_health_events.restaurant_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = TRUE
              AND rm.role IN ('OWNER'::public.restaurant_member_role_enum, 'MANAGER'::public.restaurant_member_role_enum)
        )
    );

-- Source: 20261211000009_restaurant_health_score_and_fair_actions.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Admins and owners/managers read restaurant health snapshots" ON public.restaurant_health_snapshots;
CREATE POLICY "Admins and owners/managers read restaurant health snapshots"
    ON public.restaurant_health_snapshots
    FOR SELECT
    TO authenticated
    USING (
        public.has_admin_permission('ops.view')
        OR EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = restaurant_health_snapshots.restaurant_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = TRUE
              AND rm.role IN ('OWNER'::public.restaurant_member_role_enum, 'MANAGER'::public.restaurant_member_role_enum)
        )
    );

-- Source: 20261214000004_p4_1_restaurant_balance_and_settlement_v2.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Admins read restaurant_ledger_adjustments" ON public.restaurant_ledger_adjustments;
CREATE POLICY "Admins read restaurant_ledger_adjustments"
    ON public.restaurant_ledger_adjustments
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('finance.view'));

-- Source: 20260916000001_auth_profiles_trigger.sql | cmd: ALL -> permission: restaurants.approve
DROP POLICY IF EXISTS "Admins manage restaurant members" ON public.restaurant_members;
CREATE POLICY "Admins manage restaurant members" ON public.restaurant_members
    FOR ALL USING (public.has_admin_permission('restaurants.approve'));

-- Source: 20260916000001_auth_profiles_trigger.sql | cmd: SELECT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Members can view their own restaurant memberships" ON public.restaurant_members;
CREATE POLICY "Members can view their own restaurant memberships" ON public.restaurant_members
    FOR SELECT USING (auth.uid() = user_id OR public.has_admin_permission('restaurants.approve'));

-- Source: 20260918000006_pack4f_restaurant_operations.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Staff view operational audit logs" ON public.restaurant_operational_audit_logs;
CREATE POLICY "Staff view operational audit logs"
    ON public.restaurant_operational_audit_logs FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.restaurant_members rm
            WHERE rm.restaurant_id = restaurant_operational_audit_logs.restaurant_id
              AND rm.user_id = auth.uid()
              AND rm.is_active = true
              AND (rm.role IN ('OWNER', 'MANAGER') OR 'MANAGE_OPERATIONS' = ANY(rm.permissions))
        ) OR public.has_admin_permission('ops.view')
    );

-- Source: 20260918000001_pack4a_custom_meal_workflow.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "Restaurants manage own quotes" ON public.restaurant_quotes;
CREATE POLICY "Restaurants manage own quotes"
    ON public.restaurant_quotes FOR ALL
    USING (
        public.is_restaurant_member(restaurant_id)
        OR public.has_admin_permission('ops.act')
    );

-- Source: 20260918000001_pack4a_custom_meal_workflow.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Strict competitor quote isolation" ON public.restaurant_quotes;
CREATE POLICY "Strict competitor quote isolation"
    ON public.restaurant_quotes FOR SELECT
    USING (
        public.has_admin_permission('ops.view')
        OR public.is_restaurant_member(restaurant_id)
        OR public.is_custom_meal_request_owner(request_id, auth.uid())
    );

-- Source: 20261202000011_store_evidence_and_duplicate_checks.sql | cmd: DELETE -> permission: restaurants.approve
DROP POLICY IF EXISTS "Admins can delete store evidence" ON public.restaurant_store_evidence;
CREATE POLICY "Admins can delete store evidence"
    ON public.restaurant_store_evidence
    FOR DELETE
    TO authenticated
    USING (public.has_admin_permission('restaurants.approve'));

-- Source: 20261202000011_store_evidence_and_duplicate_checks.sql | cmd: UPDATE -> permission: restaurants.approve
DROP POLICY IF EXISTS "Admins can update store evidence" ON public.restaurant_store_evidence;
CREATE POLICY "Admins can update store evidence"
    ON public.restaurant_store_evidence
    FOR UPDATE
    TO authenticated
    USING (public.has_admin_permission('restaurants.approve'))
    WITH CHECK (public.has_admin_permission('restaurants.approve'));

-- Source: 20261202000011_store_evidence_and_duplicate_checks.sql | cmd: SELECT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Applicants and admins can read store evidence" ON public.restaurant_store_evidence;
CREATE POLICY "Applicants and admins can read store evidence"
    ON public.restaurant_store_evidence
    FOR SELECT
    TO authenticated
    USING (
        owner_user_id = auth.uid()
        OR EXISTS (
            SELECT 1
            FROM public.restaurant_applications a
            WHERE a.id = application_id
              AND a.applicant_user_id = auth.uid()
        )
        OR public.has_admin_permission('restaurants.approve')
    );

-- Source: 20260918000002_pack4b_reservation_system.sql | cmd: ALL -> permission: ops.act
DROP POLICY IF EXISTS "Tables manageable by managers and owners" ON public.restaurant_tables;
CREATE POLICY "Tables manageable by managers and owners" ON public.restaurant_tables
  FOR ALL USING (
    public.has_restaurant_permission(auth.uid(), restaurant_id, 'MANAGE_RESERVATIONS')
    OR public.has_admin_permission('ops.act')
  );

-- Source: 20260918000002_pack4b_reservation_system.sql | cmd: SELECT -> permission: ops.view
DROP POLICY IF EXISTS "Tables viewable by restaurant members" ON public.restaurant_tables;
CREATE POLICY "Tables viewable by restaurant members" ON public.restaurant_tables
  FOR SELECT USING (
    public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_RESERVATIONS')
    OR public.has_admin_permission('ops.view')
  );

-- Source: 20260928000100_restaurant_two_gate_lifecycle.sql | cmd: DELETE -> permission: restaurants.approve
DROP POLICY IF EXISTS "rvd_admin_delete" ON public.restaurant_verification_documents;
CREATE POLICY rvd_admin_delete ON public.restaurant_verification_documents
FOR DELETE TO authenticated
USING (public.has_admin_permission('restaurants.approve'));

-- Source: 20260928000100_restaurant_two_gate_lifecycle.sql | cmd: UPDATE -> permission: restaurants.approve
DROP POLICY IF EXISTS "rvd_admin_update" ON public.restaurant_verification_documents;
CREATE POLICY rvd_admin_update ON public.restaurant_verification_documents
FOR UPDATE TO authenticated
USING (public.has_admin_permission('restaurants.approve'))
WITH CHECK (public.has_admin_permission('restaurants.approve'));

-- Source: 20260928000100_restaurant_two_gate_lifecycle.sql | cmd: SELECT -> permission: restaurants.approve
DROP POLICY IF EXISTS "rvd_applicant_select" ON public.restaurant_verification_documents;
CREATE POLICY rvd_applicant_select ON public.restaurant_verification_documents
FOR SELECT TO authenticated
USING (owner_user_id = auth.uid() OR public.has_admin_permission('restaurants.approve'));

-- Source: 20260908000001_mlohub_core_schema.sql | cmd: INSERT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Admins can insert restaurants" ON public.restaurants;
CREATE POLICY "Admins can insert restaurants" ON public.restaurants
    FOR INSERT WITH CHECK (public.has_admin_permission('restaurants.approve'));

-- Source: 20260908000001_mlohub_core_schema.sql | cmd: UPDATE -> permission: restaurants.approve
DROP POLICY IF EXISTS "Owners and Admins can update restaurant" ON public.restaurants;
CREATE POLICY "Owners and Admins can update restaurant" ON public.restaurants
    FOR UPDATE USING (public.is_restaurant_member(id) OR public.has_admin_permission('restaurants.approve'));

-- Source: 20260917000010_stage13_restaurant_onboarding_lifecycle.sql | cmd: SELECT -> permission: restaurants.approve
DROP POLICY IF EXISTS "Public can view approved and open restaurants" ON public.restaurants;
CREATE POLICY "Public can view approved and open restaurants"
    ON public.restaurants
    FOR SELECT
    USING (
        (is_verified = TRUE AND verification_status = 'VERIFIED' AND is_published = TRUE AND is_active = TRUE)
        OR public.is_restaurant_member(id)
        OR public.has_admin_permission('restaurants.approve')
    );

-- Source: 20260928000500_final_restaurant_closure.sql | cmd: SELECT -> permission: restaurants.approve
DROP POLICY IF EXISTS "restaurant_customer_visibility_closure" ON public.restaurants;
CREATE POLICY restaurant_customer_visibility_closure ON public.restaurants AS RESTRICTIVE FOR SELECT TO anon,authenticated
USING (public.has_admin_permission('restaurants.approve') OR public.is_restaurant_member(id) OR
 (is_active IS TRUE AND is_published IS TRUE AND is_verified IS TRUE AND verification_status='VERIFIED' AND launch_status='PUBLISHED' AND archived_at IS NULL AND name NOT ILIKE '[DELETED]%'));

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Public read review aspects" ON public.review_aspect_ratings;
CREATE POLICY "Public read review aspects" ON public.review_aspect_ratings
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.reviews r
            WHERE r.id = review_id
              AND (r.visibility_status = 'PUBLISHED' OR r.user_id = auth.uid() OR public.has_admin_permission('moderation.act'))
        )
    );

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Authenticated users view own helpfulness votes" ON public.review_helpfulness_votes;
CREATE POLICY "Authenticated users view own helpfulness votes" ON public.review_helpfulness_votes
    FOR SELECT USING (auth.uid() = user_id OR public.has_admin_permission('moderation.act'));

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Admins view integrity flags" ON public.review_integrity_flags;
CREATE POLICY "Admins view integrity flags" ON public.review_integrity_flags
    FOR SELECT USING (public.has_admin_permission('moderation.act'));

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Public read review item ratings" ON public.review_item_ratings;
CREATE POLICY "Public read review item ratings" ON public.review_item_ratings
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.reviews r
            WHERE r.id = review_id
              AND (r.visibility_status = 'PUBLISHED' OR r.user_id = auth.uid() OR public.has_admin_permission('moderation.act'))
        )
    );

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: DELETE -> permission: moderation.act
DROP POLICY IF EXISTS "Authors delete review media" ON public.review_media;
CREATE POLICY "Authors delete review media" ON public.review_media
    FOR DELETE USING (
        EXISTS (
            SELECT 1 FROM public.reviews r
            WHERE r.id = review_id
              AND r.user_id = auth.uid()
        )
        OR public.has_admin_permission('moderation.act')
    );

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: INSERT -> permission: moderation.act
DROP POLICY IF EXISTS "Authors insert review media" ON public.review_media;
CREATE POLICY "Authors insert review media" ON public.review_media
    FOR INSERT WITH CHECK (
        EXISTS (
            SELECT 1 FROM public.reviews r
            WHERE r.id = review_id
              AND r.user_id = auth.uid()
        )
        OR public.has_admin_permission('moderation.act')
    );

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Public read approved review media" ON public.review_media;
CREATE POLICY "Public read approved review media" ON public.review_media
    FOR SELECT USING (
        (moderation_status = 'APPROVED'
         AND EXISTS (
            SELECT 1 FROM public.reviews r
            WHERE r.id = review_id
              AND (r.visibility_status = 'PUBLISHED' OR r.user_id = auth.uid() OR public.has_admin_permission('moderation.act'))
         ))
        OR (auth.uid() IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.reviews r
            WHERE r.id = review_id AND r.user_id = auth.uid()
        ))
        OR public.has_admin_permission('moderation.act')
    );

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: ALL -> permission: moderation.act
DROP POLICY IF EXISTS "Admins manage moderation cases" ON public.review_moderation_cases;
CREATE POLICY "Admins manage moderation cases" ON public.review_moderation_cases
    FOR ALL USING (public.has_admin_permission('moderation.act'));

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Admins view moderation events" ON public.review_moderation_events;
CREATE POLICY "Admins view moderation events" ON public.review_moderation_events
    FOR SELECT USING (public.has_admin_permission('moderation.act'));

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Reporters view own reports" ON public.review_reports;
CREATE POLICY "Reporters view own reports" ON public.review_reports
    FOR SELECT USING (auth.uid() = reporter_user_id OR public.has_admin_permission('moderation.act'));

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Merchant and Admin view response versions" ON public.review_response_versions;
CREATE POLICY "Merchant and Admin view response versions" ON public.review_response_versions
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.review_responses resp
            WHERE resp.id = response_id
              AND (public.has_restaurant_permission(auth.uid(), resp.restaurant_id, 'VIEW_REVIEWS') OR public.has_admin_permission('moderation.act'))
        )
    );

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Public read published responses" ON public.review_responses;
CREATE POLICY "Public read published responses" ON public.review_responses
    FOR SELECT USING (
        status = 'PUBLISHED'
        OR public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_REVIEWS')
        OR public.has_admin_permission('moderation.act')
    );

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Public read review tags" ON public.review_tags;
CREATE POLICY "Public read review tags" ON public.review_tags
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.reviews r
            WHERE r.id = review_id
              AND (r.visibility_status = 'PUBLISHED' OR r.user_id = auth.uid() OR public.has_admin_permission('moderation.act'))
        )
    );

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Authors and Admins read review versions" ON public.review_versions;
CREATE POLICY "Authors and Admins read review versions" ON public.review_versions
    FOR SELECT USING (
        auth.uid() = editor_user_id
        OR EXISTS (SELECT 1 FROM public.reviews r WHERE r.id = review_id AND r.user_id = auth.uid())
        OR public.has_admin_permission('moderation.act')
    );

-- Source: 20260918000004_pack4d_reviews_trust.sql | cmd: SELECT -> permission: moderation.act
DROP POLICY IF EXISTS "Public read published reviews" ON public.reviews;
CREATE POLICY "Public read published reviews" ON public.reviews
    FOR SELECT USING (
        visibility_status = 'PUBLISHED'
        OR auth.uid() = user_id
        OR public.has_restaurant_permission(auth.uid(), restaurant_id, 'VIEW_REVIEWS')
        OR public.has_admin_permission('moderation.act')
    );

-- Source: 20260927000200_security_aal2_ratelimits.sql | cmd: SELECT -> permission: audit.view
DROP POLICY IF EXISTS "Admins can view security_events" ON public.security_events;
CREATE POLICY "Admins can view security_events" ON public.security_events FOR SELECT TO authenticated USING (public.has_admin_permission('audit.view'));

-- Source: 20261214000004_p4_1_restaurant_balance_and_settlement_v2.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "Admins read settlement_engine_switch_requests" ON public.settlement_engine_switch_requests;
CREATE POLICY "Admins read settlement_engine_switch_requests"
    ON public.settlement_engine_switch_requests
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('finance.view'));

-- Source: 20261211000011_pwa_web_push_and_support_tickets.sql | cmd: UPDATE -> permission: support.reply
DROP POLICY IF EXISTS "Admins update support tickets" ON public.support_tickets;
CREATE POLICY "Admins update support tickets"
    ON public.support_tickets
    FOR UPDATE
    TO authenticated
    USING (public.has_admin_permission('support.reply'));

-- Source: 20261211000011_pwa_web_push_and_support_tickets.sql | cmd: SELECT -> permission: support.view
DROP POLICY IF EXISTS "Users read own support tickets" ON public.support_tickets;
CREATE POLICY "Users read own support tickets"
    ON public.support_tickets
    FOR SELECT
    TO authenticated
    USING (user_id = auth.uid() OR public.has_admin_permission('support.view'));

-- Source: 20260923000003_admin_governance_operations.sql | cmd: SELECT -> permission: audit.view
DROP POLICY IF EXISTS "Admins can view worker heartbeats" ON public.system_worker_heartbeats;
CREATE POLICY "Admins can view worker heartbeats"
    ON public.system_worker_heartbeats
    FOR SELECT
    TO authenticated
    USING (public.has_admin_permission('audit.view'));

-- Source: 20261214000017_p4_5_invoicing_tax_fiscal_and_reports.sql | cmd: SELECT -> permission: finance.view
DROP POLICY IF EXISTS "p_admin_select_tax_change_req" ON public.tax_settings_change_requests;
CREATE POLICY p_admin_select_tax_change_req ON public.tax_settings_change_requests
    FOR SELECT USING (public.has_admin_permission('finance.view'));
