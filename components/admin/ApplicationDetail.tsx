import { Typography } from '../../theme/typography';
import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, Modal, TouchableOpacity, ScrollView, ActivityIndicator, Image, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  RestaurantApplication,
  RestaurantVerificationDocument,
  RestaurantStoreEvidence,
  ApplicationDuplicateFlag,
  RequestedChangeItem,
} from '../../types/domain';
import {
  listDocumentsForApplication,
  createTemporaryDocumentAccessUrl,
  reviewVerificationDocument,
} from '../../services/MerchantVerificationService';
import {
  listStoreEvidenceForApplication,
  createSignedStoreEvidenceUrl,
  reviewStoreEvidence,
  checkApplicationDuplicates,
} from '../../services/StoreEvidenceService';
import { DuplicateFlagsBanner } from './application-review/DuplicateFlagsBanner';
import { ReviewOverviewCards } from './application-review/ReviewOverviewCards';
import { ReviewItemsCard, ReviewItemDescriptor } from './application-review/ReviewItemsCard';
import { ReviewDecisionBar } from './application-review/ReviewDecisionBar';
import { getItemLabel, parseStoredReason } from './application-review/reviewReasons';
import { translate } from '../../i18n/translate';

interface ApplicationDetailProps {
  application: RestaurantApplication | null;
  visible: boolean;
  onClose: () => void;
  onApprove: (appId: string) => Promise<void>;
  onReject: (appId: string, reason: string) => Promise<void>;
  onRequestChanges?: (appId: string, note: string, items?: RequestedChangeItem[]) => Promise<void>;
  onInspectApplication?: (appId: string) => void;
  onInspectRestaurant?: (restaurantId: string) => void;
  language?: 'en' | 'sw';
}

const REQUIRED_DOCS = ['BUSINESS_LICENSE', 'TIN_DOCUMENT', 'FOOD_OPERATION_DOCUMENT'];
const REQUIRED_PHOTOS = ['STOREFRONT', 'KITCHEN'];

export const ApplicationDetail: React.FC<ApplicationDetailProps> = ({
  application,
  visible,
  onClose,
  onApprove,
  onReject,
  onRequestChanges,
  onInspectApplication,
  onInspectRestaurant,
  language = 'en',
}) => {
  const { colors } = useTheme();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [documents, setDocuments] = useState<RestaurantVerificationDocument[]>([]);
  const [evidence, setEvidence] = useState<RestaurantStoreEvidence[]>([]);
  const [dupFlags, setDupFlags] = useState<ApplicationDuplicateFlag[]>([]);
  const [loading, setLoading] = useState(false);
  const [checkingDup, setCheckingDup] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [preview, setPreview] = useState<{ title: string; url: string } | null>(null);

  useEffect(() => {
    if (!visible || !application?.id) {
      setDocuments([]);
      setEvidence([]);
      setDupFlags([]);
      return;
    }
    setDupFlags(application.duplicateFlags || []);
    setLoading(true);
    Promise.all([
      listDocumentsForApplication(application.id).catch(() => []),
      listStoreEvidenceForApplication(application.id).catch(() => []),
    ])
      .then(([docs, ev]) => {
        setDocuments(docs);
        setEvidence(ev);
      })
      .finally(() => setLoading(false));
  }, [visible, application?.id]);

  const canApprove = useMemo(() => {
    const docsOk = REQUIRED_DOCS.every((t) =>
      documents.some((d) => d.documentType === t && d.verificationStatus === 'VERIFIED')
    );
    const photosOk = REQUIRED_PHOTOS.every((k) =>
      evidence.some((e) => e.kind === k && e.status === 'ACCEPTED')
    );
    return docsOk && photosOk;
  }, [documents, evidence]);

  const rejectedItems = useMemo<RequestedChangeItem[]>(() => {
    const docItems: RequestedChangeItem[] = documents
      .filter((d) => d.verificationStatus === 'REJECTED')
      .map((d) => ({
        kind: 'DOCUMENT',
        key: d.documentType,
        item_id: d.id,
        label_en: getItemLabel(d.documentType, 'en'),
        label_sw: getItemLabel(d.documentType, 'sw'),
        reason_en: parseStoredReason(d.rejectionReason, 'en'),
        reason_sw: parseStoredReason(d.rejectionReason, 'sw'),
        reason: d.rejectionReason || '',
      }));
    const evItems: RequestedChangeItem[] = evidence
      .filter((e) => e.status === 'REJECTED')
      .map((e) => ({
        kind: 'EVIDENCE',
        key: e.kind,
        item_id: e.id,
        label_en: getItemLabel(e.kind, 'en'),
        label_sw: getItemLabel(e.kind, 'sw'),
        reason_en: parseStoredReason(e.rejectReason, 'en'),
        reason_sw: parseStoredReason(e.rejectReason, 'sw'),
        reason: e.rejectReason || '',
      }));
    return [...docItems, ...evItems];
  }, [documents, evidence]);

  if (!application) return null;
  const isSelfApplication = Boolean(user?.id && application.applicantUserId === user.id);

  const handleRunDupCheck = async () => {
    setCheckingDup(true);
    try {
      const res = await checkApplicationDuplicates(application.id);
      setDupFlags(res.flags);
      showToast({
        message: res.flagCount > 0 ? `${res.flagCount} duplicate flag(s) detected.` : 'No duplicate flags found.',
        type: res.flagCount > 0 ? 'warning' : 'success',
      });
    } catch (err: any) {
      showToast({ message: err?.message || 'Duplicate check failed', type: 'error' });
    } finally {
      setCheckingDup(false);
    }
  };

  const handleViewLarge = async (item: ReviewItemDescriptor) => {
    try {
      const url =
        item.kind === 'DOCUMENT'
          ? await createTemporaryDocumentAccessUrl(item.storagePath, 900)
          : await createSignedStoreEvidenceUrl(item.storagePath, 900);
      if (/\.(jpg|jpeg|png|webp)$/i.test(item.storagePath)) {
        setPreview({ title: getItemLabel(item.key, language), url });
      } else {
        await Linking.openURL(url);
      }
    } catch (err: any) {
      showToast({ message: err?.message || 'Could not open file preview', type: 'error' });
    }
  };

  const handleItemDecision = async (item: ReviewItemDescriptor, accept: boolean, reason?: string) => {
    setBusyKey(item.id);
    try {
      if (item.kind === 'DOCUMENT') {
        await reviewVerificationDocument(item.id, accept ? 'VERIFIED' : 'REJECTED', reason);
        setDocuments(await listDocumentsForApplication(application.id));
      } else {
        await reviewStoreEvidence({ evidenceId: item.id, decision: accept ? 'ACCEPTED' : 'REJECTED', reason });
        setEvidence(await listStoreEvidenceForApplication(application.id));
      }
      showToast({ message: accept ? (translate("admin.applicationDetail.accepted", language)) : (translate("admin.applicationDetail.rejected", language)), type: 'success' });
    } catch (err: any) {
      showToast({ message: err?.message || 'Review update failed', type: 'error' });
    } finally {
      setBusyKey(null);
    }
  };

  const runDecision = async (fn: () => Promise<void>, okMsg: string, type: 'success' | 'info' = 'success') => {
    setIsProcessing(true);
    try {
      await fn();
      showToast({ message: okMsg, type });
      onClose();
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'center', padding: 12 }}>
        <View style={{ flex: 1, maxHeight: '94%', maxWidth: 720, width: '100%', alignSelf: 'center', backgroundColor: colors.appBackground, borderRadius: Radii.lg, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary }} numberOfLines={1}>
                {application.businessName || application.id}
              </Text>
              <Text style={{ fontSize: Typography.caption.fontSize, color: colors.textSecondary }}>
                {application.id} • {application.status}
              </Text>
            </View>
            <TouchableOpacity accessibilityLabel="Action" onPress={onClose} style={{ padding: 6 }}>
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }}>
            <DuplicateFlagsBanner
              flags={dupFlags}
              isChecking={checkingDup}
              language={language}
              colors={colors}
              onRunCheck={() => void handleRunDupCheck()}
              onInspectApplication={onInspectApplication}
              onInspectRestaurant={onInspectRestaurant}
            />
            <ReviewOverviewCards application={application} evidence={evidence} language={language} colors={colors} />
            {loading ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <ReviewItemsCard
                documents={documents}
                evidence={evidence}
                busyKey={busyKey}
                language={language}
                colors={colors}
                onViewLarge={(it) => void handleViewLarge(it)}
                onAcceptItem={(it) => handleItemDecision(it, true)}
                onRejectItem={(it, reason) => handleItemDecision(it, false, reason)}
              />
            )}
          </ScrollView>

          {['PENDING', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED'].includes(application.status) && (
            <ReviewDecisionBar
              canApprove={canApprove}
              isSelfApplication={isSelfApplication}
              rejectedItems={rejectedItems}
              isProcessing={isProcessing}
              language={language}
              colors={colors}
              onApprove={() => runDecision(() => onApprove(application.id), translate("admin.applicationDetail.applicationApproved", language))}
              onSendBack={(reason, items) =>
                onRequestChanges
                  ? runDecision(() => onRequestChanges(application.id, reason, items), translate("admin.applicationDetail.sentBackForChanges", language))
                  : Promise.resolve()
              }
              onReject={(reason) => runDecision(() => onReject(application.id, reason), translate("admin.applicationDetail.applicationRejected", language), 'info')}
            />
          )}
        </View>
      </View>

      <Modal visible={Boolean(preview)} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.88)', padding: 16, justifyContent: 'center' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Text style={{ color: colors.white, fontSize: Typography.body.fontSize, fontWeight: '800' }}>{preview?.title}</Text>
            <TouchableOpacity accessibilityLabel="Action" onPress={() => setPreview(null)} style={{ padding: 6 }}>
              <Ionicons name="close-circle" size={28} color={colors.white} />
            </TouchableOpacity>
          </View>
          {preview && <Image source={{ uri: preview.url }} style={{ width: '100%', height: '78%' }} resizeMode="contain" />}
        </View>
      </Modal>
    </Modal>
  );
};
