import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { ApplicationRepository } from '../repositories/applications.repository';
import { listDocumentsForApplication } from '../services/MerchantVerificationService';
import { listStoreEvidenceForApplication } from '../services/StoreEvidenceService';
import { RestaurantApplication, RestaurantBusinessType, StoreEvidenceKind } from '../types/domain';
import {
  SignupStep,
  SignupDraftState,
  SignupDocMap,
  RequiredDocType,
  StoreEvidenceSlotMap,
  StoreEvidenceSlotStatus,
  DocumentRequirementMap,
  INITIAL_SIGNUP_DRAFT,
  EMPTY_DOC_MAP,
  EMPTY_EVIDENCE_MAP,
  REQUIRED_SIGNUP_DOCS,
  STORE_EVIDENCE_SPECS,
} from '../components/restaurant-signup/signupTypes';

function appToDraftState(app: RestaurantApplication): SignupDraftState {
  return {
    applicationId: app.id,
    status: app.status,
    ownerName: app.ownerName || '',
    ownerPhone: app.ownerPhone || '',
    phoneVerifiedAt: app.phoneVerifiedAt || null,
    ownerEmail: app.ownerEmail || '',
    businessName: app.businessName || '',
    businessType: (app.businessType as RestaurantBusinessType) || 'MAMA_LISHE',
    cuisineType: app.cuisineType || '',
    serviceOfferings: app.serviceOfferings?.length ? app.serviceOfferings : ['DELIVERY', 'PICKUP'],
    latitude: app.latitude ?? null,
    longitude: app.longitude ?? null,
    neighborhood: app.neighborhood || '',
    address: app.address || '',
    landmark: app.landmark || '',
    region: app.region || 'Dar es Salaam',
    district: app.district || '',
    ward: app.ward || '',
    uploadDocsLater: Boolean(app.uploadDocsLater),
    rejectionReason: app.rejectionReason,
  };
}

export function useRestaurantSignupFlow(onSubmitted: () => void) {
  const { user, isAuthenticated, signUpCustomer } = useAuth();
  const [step, setStep] = useState<SignupStep>(1);
  const [draft, setDraft] = useState<SignupDraftState>(INITIAL_SIGNUP_DRAFT);
  const [docs, setDocs] = useState<SignupDocMap>(EMPTY_DOC_MAP);
  const [evidence, setEvidence] = useState<StoreEvidenceSlotMap>(EMPTY_EVIDENCE_MAP);
  const [isLoadingDraft, setIsLoadingDraft] = useState(true);
  const [hasResumableDraft, setHasResumableDraft] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [savedIndicator, setSavedIndicator] = useState(false);
  const [smsVerificationAvailable, setSmsVerificationAvailable] = useState(false);
  const [docRequirements, setDocRequirements] = useState<DocumentRequirementMap>({});

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    let active = true;
    (async () => {
      try {
        const [{ data: sw }, { data: reqs }] = await Promise.all([
          supabase.rpc('get_public_platform_switches'),
          supabase.from('document_requirement_configs').select('document_type, required_stage'),
        ]);
        if (!active) return;
        setSmsVerificationAvailable(Boolean((sw as any)?.phone_login_enabled));
        if (Array.isArray(reqs)) {
          const map: DocumentRequirementMap = {};
          for (const r of reqs as any[]) {
            map[String(r.document_type)] = r.required_stage;
          }
          setDocRequirements(map);
        }
      } catch {
        // Default to allowing submit without SMS when switches cannot be fetched
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const hydrateDocs = useCallback(async (applicationId: string) => {
    try {
      const [existingDocs, existingEvidence] = await Promise.all([
        listDocumentsForApplication(applicationId).catch(() => []),
        listStoreEvidenceForApplication(applicationId).catch(() => []),
      ]);
      const nextDocs: SignupDocMap = { ...EMPTY_DOC_MAP };
      for (const spec of REQUIRED_SIGNUP_DOCS) {
        const match = [...existingDocs].reverse().find((d) => d.documentType === spec.type);
        if (match) nextDocs[spec.type] = { state: 'UPLOADED', doc: match };
      }
      setDocs(nextDocs);

      const nextEvidence: StoreEvidenceSlotMap = { ...EMPTY_EVIDENCE_MAP };
      for (const spec of STORE_EVIDENCE_SPECS) {
        const match = [...existingEvidence].reverse().find((e) => e.kind === spec.kind);
        if (match) nextEvidence[spec.kind] = { state: 'UPLOADED', progress: 100, evidence: match };
      }
      setEvidence(nextEvidence);
    } catch {
      // Leave slots in IDLE so user can upload/retry
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (!isAuthenticated || !user) {
          if (active) setIsLoadingDraft(false);
          return;
        }
        const apps = await ApplicationRepository.listMine(user.email);
        if (!active) return;

        const editable = apps.find((a) => a.status === 'DRAFT' || a.status === 'CHANGES_REQUESTED');
        if (editable) {
          setDraft(appToDraftState(editable));
          setHasResumableDraft(true);
          const targetStep = Math.min(4, Math.max(1, editable.currentStep || 2)) as SignupStep;
          setStep(targetStep);
          await hydrateDocs(editable.id);
        } else {
          const submitted = apps.find(
            (a) => a.status === 'SUBMITTED' || a.status === 'PENDING' || a.status === 'UNDER_REVIEW' || a.status === 'APPROVED'
          );
          if (submitted) {
            onSubmitted();
            return;
          }
          setDraft((prev) => ({
            ...prev,
            ownerName: prev.ownerName || user.fullName || '',
            ownerPhone: prev.ownerPhone || user.phone || '',
            ownerEmail: prev.ownerEmail || user.email || '',
            phoneVerifiedAt: (user as any).isPhoneVerified ? new Date().toISOString() : prev.phoneVerifiedAt,
          }));
        }
      } finally {
        if (active) setIsLoadingDraft(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [isAuthenticated, user?.id, user?.email, hydrateDocs, onSubmitted]);

  const onChangeDraft = useCallback((patch: Partial<SignupDraftState>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  }, []);

  const onUpdateDocSlot = useCallback((docType: RequiredDocType, patch: SignupDocMap[RequiredDocType]) => {
    setDocs((prev) => ({ ...prev, [docType]: patch }));
  }, []);

  const onUpdateEvidenceSlot = useCallback((kind: StoreEvidenceKind, patch: StoreEvidenceSlotStatus) => {
    setEvidence((prev) => ({ ...prev, [kind]: patch }));
  }, []);

  const persistServerDraft = useCallback(
    async (nextStep: SignupStep, override?: Partial<SignupDraftState>) => {
      const merged = { ...draft, ...override };
      setIsSaving(true);
      try {
        const saved = await ApplicationRepository.saveDraft(merged.applicationId, {
          owner_name: merged.ownerName.trim(),
          owner_phone: merged.ownerPhone.trim(),
          owner_email: merged.ownerEmail.trim() || undefined,
          business_name: merged.businessName.trim() || undefined,
          business_type: merged.businessType,
          cuisine_type: merged.cuisineType.trim() || undefined,
          service_offerings: merged.serviceOfferings,
          neighborhood: merged.neighborhood.trim() || undefined,
          address: merged.address.trim() || undefined,
          landmark: merged.landmark.trim() || undefined,
          region: merged.region.trim() || undefined,
          district: merged.district.trim() || undefined,
          ward: merged.ward.trim() || undefined,
          latitude: merged.latitude,
          longitude: merged.longitude,
          upload_docs_later: merged.uploadDocsLater,
          current_step: nextStep,
        });
        setDraft(appToDraftState(saved));
        setSavedIndicator(true);
        setStep(nextStep);
      } finally {
        setIsSaving(false);
      }
    },
    [draft]
  );

  const handleCreateAccountAndDraft = useCallback(
    async (params: {
      ownerName: string;
      ownerPhone: string;
      ownerEmail: string;
      password: string;
      phoneVerifiedAt: string | null;
    }) => {
      const res = await signUpCustomer({
        fullName: params.ownerName,
        email: params.ownerEmail,
        phone: params.ownerPhone,
        password: params.password,
      });
      if (!res?.session) {
        throw new Error('Could not start your session. Please sign in to continue.');
      }
      await persistServerDraft(2, {
        ownerName: params.ownerName,
        ownerPhone: params.ownerPhone,
        ownerEmail: params.ownerEmail,
        phoneVerifiedAt: params.phoneVerifiedAt,
      });
    },
    [signUpCustomer, persistServerDraft]
  );

  const handleContinueAuthenticated = useCallback(
    async (params: { ownerName: string; ownerPhone: string; phoneVerifiedAt: string | null }) => {
      await persistServerDraft(2, params);
    },
    [persistServerDraft]
  );

  const handleSubmitApplication = useCallback(async () => {
    if (!draft.applicationId) {
      throw new Error('Save your draft first before submitting.');
    }
    setIsSubmitting(true);
    try {
      await ApplicationRepository.submitDraft(draft.applicationId);
      onSubmitted();
    } finally {
      setIsSubmitting(false);
    }
  }, [draft.applicationId, onSubmitted]);

  return {
    userId: user?.id || '',
    isAuthenticated,
    step,
    setStep,
    draft,
    docs,
    evidence,
    isLoadingDraft,
    hasResumableDraft,
    isSaving,
    isSubmitting,
    savedIndicator,
    smsVerificationAvailable,
    docRequirements,
    onChangeDraft,
    onUpdateDocSlot,
    onUpdateEvidenceSlot,
    persistServerDraft,
    handleCreateAccountAndDraft,
    handleContinueAuthenticated,
    handleSubmitApplication,
  };
}
