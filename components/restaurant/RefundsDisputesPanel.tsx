import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Modal,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Shadows } from '../../theme/shadows';
import { Typography } from '../../theme/typography';
import { formatTzs } from '../../utils/formatters';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { RefundRequest, FinancialDispute } from '../../types/domain';
import { DisputesRepository } from '../../repositories/disputes.repository';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, lightColors } from '../../theme/palettes';
import { createStyles } from './earnings/refundsStyles';
import { useToast } from '../../context/ToastContext';
import { useLanguage } from '../../context/LanguageContext';
import { DisputeEvidenceModal } from './earnings/DisputeEvidenceModal';

let colors: ThemeColors = lightColors;

export interface RefundsDisputesPanelProps {
  refunds: RefundRequest[];
  disputes: FinancialDispute[];
  onRefresh?: () => Promise<void>;
  language?: 'en' | 'sw';
}

export const RefundsDisputesPanel: React.FC<RefundsDisputesPanelProps> = ({
  refunds,
  disputes,
  onRefresh,
  language = 'en',
}) => {
  const { colors: _tc } = useTheme();
  colors = _tc;
  styles = createStyles(colors);

  const [activeTab, setActiveTab] = useState<'REFUNDS' | 'DISPUTES'>('REFUNDS');
  const [selectedDispute, setSelectedDispute] = useState<FinancialDispute | null>(null);
  const [evidenceDescription, setEvidenceDescription] = useState('');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [isSubmittingEvidence, setIsSubmittingEvidence] = useState(false);
  const [acknowledgedIds, setAcknowledgedIds] = useState<Set<string>>(new Set());
  const { showToast } = useToast();
  const { t } = useLanguage();

  const handleAcknowledge = (id: string) => {
    setAcknowledgedIds((prev) => new Set([...prev, id]));
    showToast({ message: t('portalRefundApproved'), type: 'success' });
  };

  const handleOpenEvidenceModal = (dispute: FinancialDispute) => {
    setSelectedDispute(dispute);
    setEvidenceDescription('');
    setEvidenceUrl('');
  };

  const handleSubmitEvidence = async () => {
    if (!selectedDispute) return;
    if (!evidenceDescription.trim()) {
      showToast({
        message: language === 'sw' ? 'Tafadhali eleza ushahidi wako.' : 'Please provide an explanation of the evidence.',
        type: 'warning',
      });
      return;
    }

    try {
      setIsSubmittingEvidence(true);
      const res = await DisputesRepository.addEvidence({
        disputeId: selectedDispute.id,
        filePath: evidenceUrl.trim() || 'merchant_portal_statement',
        fileType: 'text/plain',
        description: evidenceDescription.trim(),
      });

      if (res.success) {
        showToast({ message: t('portalDisputeSubmitted'), type: 'success' });
        setSelectedDispute(null);
        if (onRefresh) await onRefresh();
      } else {
        showToast({ message: res.error || t('portalDisputeFailed'), type: 'error' });
      }
    } finally {
      setIsSubmittingEvidence(false);
    }
  };

  const getRefundBadge = (status: string) => {
    switch (status) {
      case 'COMPLETED':
      case 'APPROVED':
        return <Badge label={language === 'sw' ? 'Imerudishwa' : 'Refund Approved'} variant="error" size="sm" />;
      case 'REJECTED':
        return <Badge label={language === 'sw' ? 'Imekataliwa' : 'Declined'} variant="success" size="sm" />;
      default:
        return <Badge label={language === 'sw' ? 'Inakaguliwa' : 'Under Review'} variant="warning" size="sm" />;
    }
  };

  const getDisputeBadge = (status: string) => {
    switch (status) {
      case 'RESOLVED':
        return <Badge label={language === 'sw' ? 'Imetatuliwa' : 'Resolved'} variant="success" size="sm" />;
      case 'UNDER_REVIEW':
      case 'EVIDENCE_PERIOD':
        return <Badge label={language === 'sw' ? 'Ushahidi Unahitajika' : 'Action Required'} variant="error" size="sm" />;
      default:
        return <Badge label={language === 'sw' ? 'Wazi' : 'Open Claim'} variant="warning" size="sm" />;
    }
  };

  return (
    <View style={styles.container}>
      {/* Platform Authority Notice Banner */}
      <View style={styles.authorityNotice}>
        <Ionicons name="shield-checkmark-outline" size={20} color={colors.info} />
        <View style={{ flex: 1 }}>
          <Text style={styles.authorityTitle}>
            {language === 'sw' ? 'Mamlaka ya Kifedha ya Jukwaa' : 'Platform Dispute Governance'}
          </Text>
          <Text style={styles.authoritySub}>
            {language === 'sw'
              ? 'MloHub inasimamia marejesho na migogoro ya fedha kwa uadilifu. Migahawa haiwezi kujiridhia marejesho binafsi bali inaweza kuwasilisha ushahidi na kuthibitisha.'
              : 'Customer refunds and disputes are audited authoritatively by MloHub Platform Admin. Merchants can review claims, provide kitchen logs, and submit dispute evidence.'}
          </Text>
        </View>
      </View>

      {/* Sub-tab Switcher */}
      <View style={styles.tabSwitcher}>
        <TouchableOpacity
          style={[styles.switchBtn, activeTab === 'REFUNDS' && styles.switchBtnActive]}
          onPress={() => setActiveTab('REFUNDS')}
          activeOpacity={0.8}
        >
          <Ionicons
            name="return-down-back-outline"
            size={16}
            color={activeTab === 'REFUNDS' ? colors.primary : colors.textMuted}
          />
          <Text style={[styles.switchBtnText, activeTab === 'REFUNDS' && styles.switchBtnTextActive]}>
            {language === 'sw' ? `Marejesho (${refunds.length})` : `Customer Refunds (${refunds.length})`}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.switchBtn, activeTab === 'DISPUTES' && styles.switchBtnActive]}
          onPress={() => setActiveTab('DISPUTES')}
          activeOpacity={0.8}
        >
          <Ionicons
            name="alert-circle-outline"
            size={16}
            color={activeTab === 'DISPUTES' ? colors.primary : colors.textMuted}
          />
          <Text style={[styles.switchBtnText, activeTab === 'DISPUTES' && styles.switchBtnTextActive]}>
            {language === 'sw' ? `Migogoro (${disputes.length})` : `Financial Disputes (${disputes.length})`}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Refunds Section */}
      {activeTab === 'REFUNDS' && (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.listContainer}>
          {refunds.length === 0 ? (
            <EmptyState
              title={language === 'sw' ? 'Hakuna Marejesho' : 'Zero Refund Requests'}
              message={
                language === 'sw'
                  ? 'Hakuna madai ya kurudishiwa pesa yaliyowasilishwa kwa mgahawa wako.'
                  : 'No customer refund claims are currently registered for your store.'
              }
              icon="checkmark-circle-outline"
            />
          ) : (
            refunds.map((ref) => {
              const isAck = acknowledgedIds.has(ref.id);
              const requestedAmt = Number(ref.requestedAmountTzs || 0);
              const approvedAmt = ref.approvedAmountTzs ? Number(ref.approvedAmountTzs) : null;

              return (
                <View key={ref.id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <View style={styles.cardHeaderLeft}>
                      <Text style={styles.cardOrderRef}>
                        {ref.orderId ? `Order #${ref.orderId}` : `Payment Ref #${ref.paymentId}`}
                      </Text>
                      <Text style={styles.cardDate}>
                        {new Date(ref.requestedAt).toLocaleDateString([], {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </Text>
                    </View>
                    {getRefundBadge(ref.status)}
                  </View>

                  <View style={styles.cardBody}>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>{language === 'sw' ? 'Sababu:' : 'Customer Claim:'}</Text>
                      <Text style={styles.infoVal}>{ref.reasonCode} {ref.reasonDetail ? `• ${ref.reasonDetail}` : ''}</Text>
                    </View>

                    <View style={styles.amountsRow}>
                      <View>
                        <Text style={styles.amountLabel}>{language === 'sw' ? 'Kiasi Kilichoombwa' : 'Requested'}</Text>
                        <Text style={styles.amountVal}>{formatTzs(requestedAmt)}</Text>
                      </View>
                      <View>
                        <Text style={styles.amountLabel}>{language === 'sw' ? 'Athari ya Kifedha' : 'Settlement Deduction'}</Text>
                        <Text style={[styles.amountVal, { color: colors.danger }]}>
                          {approvedAmt !== null ? formatTzs(approvedAmt) : language === 'sw' ? 'Inasubiri ukaguzi' : 'Pending Review'}
                        </Text>
                      </View>
                    </View>

                    {ref.failureReason && (
                      <View style={styles.resolutionBox}>
                        <Text style={styles.resolutionTitle}>{language === 'sw' ? 'Uamuzi:' : 'Resolution:'}</Text>
                        <Text style={styles.resolutionText}>{ref.failureReason}</Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.cardFooter}>
                    <TouchableOpacity
                      style={[styles.ackBtn, isAck && styles.ackBtnDisabled]}
                      disabled={isAck}
                      onPress={() => handleAcknowledge(ref.id)}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name={isAck ? 'checkmark-circle' : 'checkmark-circle-outline'}
                        size={16}
                        color={isAck ? colors.success : colors.textPrimary}
                      />
                      <Text style={[styles.ackBtnText, isAck && { color: colors.success }]}>
                        {isAck ? (language === 'sw' ? 'Imethibitishwa' : 'Acknowledged') : language === 'sw' ? 'Thibitisha' : 'Acknowledge'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Disputes Section */}
      {activeTab === 'DISPUTES' && (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.listContainer}>
          {disputes.length === 0 ? (
            <EmptyState
              title={language === 'sw' ? 'Hakuna Migogoro' : 'Zero Financial Disputes'}
              message={
                language === 'sw'
                  ? 'Akaunti yako ya biashara haina mgogoro wowote wa kifedha.'
                  : 'No customer dispute claims or chargeback investigations are open.'
              }
              icon="shield-checkmark-outline"
            />
          ) : (
            disputes.map((disp) => {
              const disputedAmt = Number(disp.disputedAmountTzs || 0);
              const deadlineDate = disp.evidenceDeadlineAt ? new Date(disp.evidenceDeadlineAt) : null;
              const isOverdue = deadlineDate ? deadlineDate.getTime() < Date.now() : false;

              return (
                <View key={disp.id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <View style={styles.cardHeaderLeft}>
                      <Text style={styles.cardOrderRef}>
                        {disp.orderId ? `Order #${disp.orderId}` : `Dispute Ref #${disp.id.slice(0, 8)}`}
                      </Text>
                      <Text style={styles.cardDate}>
                        {new Date(disp.openedAt).toLocaleDateString([], {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </Text>
                    </View>
                    {getDisputeBadge(disp.status)}
                  </View>

                  <View style={styles.cardBody}>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoLabel}>{language === 'sw' ? 'Madai ya Mteja:' : 'Dispute Reason:'}</Text>
                      <Text style={styles.infoVal}>{disp.reasonCode} {disp.description ? `• ${disp.description}` : ''}</Text>
                    </View>

                    <View style={styles.amountsRow}>
                      <View>
                        <Text style={styles.amountLabel}>{language === 'sw' ? 'Kiasi Kwenye Mgogoro' : 'Disputed Amount'}</Text>
                        <Text style={[styles.amountVal, { color: colors.danger }]}>{formatTzs(disputedAmt)}</Text>
                      </View>

                      {deadlineDate && (
                        <View>
                          <Text style={styles.amountLabel}>
                            {language === 'sw' ? 'Mwisho wa Ushahidi' : 'Evidence Deadline'}
                          </Text>
                          <Text style={[styles.amountVal, isOverdue ? { color: colors.danger } : { color: colors.warning }]}>
                            {deadlineDate.toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </Text>
                        </View>
                      )}
                    </View>

                    {disp.resolution && (
                      <View style={styles.resolutionBox}>
                        <Text style={styles.resolutionTitle}>{language === 'sw' ? 'Uamuzi wa Jukwaa:' : 'Platform Resolution:'}</Text>
                        <Text style={styles.resolutionText}>{disp.resolution}</Text>
                      </View>
                    )}
                  </View>

                  <View style={styles.cardFooter}>
                    {disp.status !== 'RESOLVED' && (
                      <TouchableOpacity
                        style={styles.evidenceBtn}
                        onPress={() => handleOpenEvidenceModal(disp)}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="document-attach-outline" size={16} color={colors.onPrimary} />
                        <Text style={styles.evidenceBtnText}>
                          {language === 'sw' ? 'Wasilisha Ushahidi' : 'Submit Evidence'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* Evidence Submission Modal */}
      <DisputeEvidenceModal
        visible={Boolean(selectedDispute)}
        language={language}
        colors={colors}
        styles={styles}
        evidenceDescription={evidenceDescription}
        evidenceUrl={evidenceUrl}
        isSubmitting={isSubmittingEvidence}
        onChangeDescription={setEvidenceDescription}
        onChangeUrl={setEvidenceUrl}
        onClose={() => setSelectedDispute(null)}
        onSubmit={() => {
          void handleSubmitEvidence();
        }}
      />
    </View>
  );
};

let styles = createStyles(lightColors);
