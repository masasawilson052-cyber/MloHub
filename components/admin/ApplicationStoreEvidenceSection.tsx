import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Radii } from '../../constants/theme';
import { useTheme } from '../../context/ThemeContext';
import {
  RestaurantStoreEvidence,
  ApplicationDuplicateFlag,
} from '../../types/domain';
import {
  listStoreEvidenceForApplication,
  createSignedStoreEvidenceUrl,
  reviewStoreEvidence,
  checkApplicationDuplicates,
} from '../../services/StoreEvidenceService';

interface Props {
  applicationId: string;
  initialDuplicateFlags?: ApplicationDuplicateFlag[];
}

export const ApplicationStoreEvidenceSection: React.FC<Props> = ({
  applicationId,
  initialDuplicateFlags = [],
}) => {
  const { colors } = useTheme();
  const [evidence, setEvidence] = useState<RestaurantStoreEvidence[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [dupFlags, setDupFlags] = useState<ApplicationDuplicateFlag[]>(initialDuplicateFlags);
  const [checkingDup, setCheckingDup] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setDupFlags(initialDuplicateFlags);
  }, [applicationId, initialDuplicateFlags]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg('');
    listStoreEvidenceForApplication(applicationId)
      .then((rows) => {
        if (active) setEvidence(rows);
      })
      .catch((err: any) => {
        if (active) setErrorMsg(err?.message || 'Failed to load store evidence.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applicationId]);

  const handleOpenSigned = async (storagePath: string) => {
    setErrorMsg('');
    try {
      const url = await createSignedStoreEvidenceUrl(storagePath, 900);
      await Linking.openURL(url);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not open signed media link.');
    }
  };

  const handleReview = async (evidenceId: string, decision: 'ACCEPTED' | 'REJECTED') => {
    if (decision === 'REJECTED' && !rejectReason.trim()) {
      setErrorMsg('Provide a reason before rejecting store evidence.');
      return;
    }
    setBusyId(evidenceId);
    setErrorMsg('');
    try {
      await reviewStoreEvidence({
        evidenceId,
        decision,
        reason: decision === 'REJECTED' ? rejectReason.trim() : undefined,
      });
      const refreshed = await listStoreEvidenceForApplication(applicationId);
      setEvidence(refreshed);
      setRejectingId(null);
      setRejectReason('');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Review failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRunDuplicateCheck = async () => {
    setCheckingDup(true);
    setErrorMsg('');
    try {
      const res = await checkApplicationDuplicates(applicationId);
      setDupFlags(res.flags);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Duplicate check failed.');
    } finally {
      setCheckingDup(false);
    }
  };

  return (
    <View style={{ gap: 10, marginTop: 14 }}>
      {/* Duplicate & Copy Check */}
      <View
        style={{
          borderWidth: 1,
          borderColor: dupFlags.length > 0 ? colors.warning : colors.border,
          backgroundColor: dupFlags.length > 0 ? colors.warningSoft : colors.surface,
          borderRadius: Radii.md,
          padding: 12,
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <Text style={{ fontSize: 13, fontWeight: '800', color: colors.textPrimary }}>
            Duplicate & Copy Check ({dupFlags.length} flags)
          </Text>
          <TouchableOpacity
            style={{
              backgroundColor: colors.primary,
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: Radii.sm,
            }}
            onPress={() => void handleRunDuplicateCheck()}
            disabled={checkingDup}
          >
            {checkingDup ? (
              <ActivityIndicator size="small" color={colors.onPrimary} />
            ) : (
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.onPrimary }}>
                Run Check
              </Text>
            )}
          </TouchableOpacity>
        </View>
        {dupFlags.length === 0 ? (
          <Text style={{ fontSize: 12, color: colors.textSecondary }}>
            No duplicate phone, TIN, similar name, nearby pin (&le;30 m), or reused photo hash flags found.
          </Text>
        ) : (
          dupFlags.map((flag, i) => (
            <View
              key={`${flag.type}-${flag.match_id}-${i}`}
              style={{
                backgroundColor: colors.card,
                padding: 8,
                borderRadius: Radii.sm,
                borderWidth: 1,
                borderColor: colors.warning,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.warning }}>
                {flag.type}
              </Text>
              <Text style={{ fontSize: 12, color: colors.textPrimary }}>{flag.detail}</Text>
            </View>
          ))
        )}
      </View>

      {/* Real-Store Photos & Video */}
      <View
        style={{
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface,
          borderRadius: Radii.md,
          padding: 12,
          gap: 8,
        }}
      >
        <Text style={{ fontSize: 13, fontWeight: '800', color: colors.textPrimary }}>
          Real-Store Photos & Walk-Through Video
        </Text>
        {!!errorMsg && <Text style={{ fontSize: 12, color: colors.danger }}>{errorMsg}</Text>}
        {loading ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : evidence.length === 0 ? (
          <Text style={{ fontSize: 12, color: colors.textSecondary }}>
            No store photos or walk-through video uploaded yet.
          </Text>
        ) : (
          evidence.map((item) => {
            const isBusy = busyId === item.id;
            return (
              <View
                key={item.id}
                style={{
                  backgroundColor: colors.card,
                  borderRadius: Radii.sm,
                  borderWidth: 1,
                  borderColor: colors.border,
                  padding: 10,
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: colors.textPrimary }}>
                    {item.kind}
                  </Text>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '800',
                      color:
                        item.status === 'ACCEPTED'
                          ? colors.success
                          : item.status === 'REJECTED'
                          ? colors.danger
                          : colors.warning,
                    }}
                  >
                    {item.status}
                  </Text>
                </View>

                <Text style={{ fontSize: 11.5, color: colors.textSecondary }}>
                  {item.liveCapture ? 'Live camera capture' : 'Not captured live'}
                  {item.distanceFromPinM != null ? ` • ${Math.round(item.distanceFromPinM)} m from pin` : ' • No GPS'}
                  {item.durationSeconds != null ? ` • ${Math.round(item.durationSeconds)}s` : ''}
                </Text>

                {item.rejectReason ? (
                  <Text style={{ fontSize: 11.5, color: colors.danger }}>Rejected: {item.rejectReason}</Text>
                ) : null}

                <View style={{ flexDirection: 'row', gap: 6, justifyContent: 'flex-end' }}>
                  <TouchableOpacity
                    style={{ paddingVertical: 5, paddingHorizontal: 9, backgroundColor: colors.primarySoft, borderRadius: Radii.sm }}
                    onPress={() => void handleOpenSigned(item.storagePath)}
                  >
                    <Ionicons name="eye-outline" size={14} color={colors.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ paddingVertical: 5, paddingHorizontal: 10, backgroundColor: colors.successSoft, borderRadius: Radii.sm }}
                    onPress={() => void handleReview(item.id, 'ACCEPTED')}
                    disabled={isBusy || item.status === 'ACCEPTED'}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.success }}>Accept</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ paddingVertical: 5, paddingHorizontal: 10, backgroundColor: colors.dangerSoft, borderRadius: Radii.sm }}
                    onPress={() => setRejectingId(rejectingId === item.id ? null : item.id)}
                    disabled={isBusy}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.danger }}>Reject</Text>
                  </TouchableOpacity>
                </View>

                {rejectingId === item.id && (
                  <View style={{ gap: 6, marginTop: 4 }}>
                    <TextInput
                      style={{
                        borderWidth: 1,
                        borderColor: colors.border,
                        borderRadius: Radii.sm,
                        padding: 8,
                        fontSize: 12,
                        color: colors.textPrimary,
                      }}
                      value={rejectReason}
                      onChangeText={setRejectReason}
                      placeholder="Reason (e.g. sign board not visible, GPS mismatch)..."
                      placeholderTextColor={colors.textMuted}
                    />
                    <TouchableOpacity
                      style={{ alignSelf: 'flex-end', backgroundColor: colors.danger, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.sm }}
                      onPress={() => void handleReview(item.id, 'REJECTED')}
                      disabled={isBusy}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: colors.onPrimary }}>
                        Confirm Reject
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          })
        )}
      </View>
    </View>
  );
};
