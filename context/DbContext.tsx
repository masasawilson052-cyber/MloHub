import { log } from '../lib/log';
import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { formatTzs } from '../utils/format';
import { UserRole } from '../types/auth';
import type { UserEntity } from '../types/auth';
import type {
  MloHubDatabaseSchema,
  RestaurantEntity,
  ReservationEntity,
  CustomMealRequestEntity,
  NotificationEntity,
  PaymentTransactionEntity,
  ReviewEntity,
} from '../types/entities';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { getAppPlatformVariant } from '../lib/appVariant';
import { runtimeConfig } from '../lib/runtimeConfig';
import { RestaurantRepository } from '../repositories/restaurants.repository';
import { ReservationRepository } from '../repositories/reservations.repository';
import { OrderRepository } from '../repositories/orders.repository';
import { CustomMealRepository } from '../repositories/customMeals.repository';
import { NotificationRepository } from '../repositories/notifications.repository';
import { ReviewRepository } from '../repositories/reviews.repository';
import { FavoritesRepository } from '../repositories/favorites.repository';
import { RealtimeService } from '../services/RealtimeService';
import { Restaurant, Reservation, Order, CustomMealRequest, Notification } from '../types/domain';

const allowLocalFallbacks = (process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') && runtimeConfig.allowLocalDataFallbacks;

const ONBOARDING_PREF_KEY = '@mlohub_onboarding_completed';

async function getClientPreference(key: string): Promise<string | null> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
    if (AsyncStorage && typeof AsyncStorage.getItem === 'function') {
      return await AsyncStorage.getItem(key);
    }
  } catch {
    // fallback to null
  }
  return null;
}

async function setClientPreference(key: string, value: string): Promise<void> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
      return;
    }
    if (AsyncStorage && typeof AsyncStorage.setItem === 'function') {
      await AsyncStorage.setItem(key, value);
      return;
    }
  } catch {
    // fallback
  }
}

export function createEmptyDbSnapshot(): MloHubDatabaseSchema {
  return {
    version: 1,
    hasCompletedOnboarding: false,
    users: [],
    customerProfiles: [],
    restaurantMemberships: [],
    sessions: [],
    activeUserId: undefined,
    restaurants: [],
    reservations: [],
    customMealRequests: [],
    payments: [],
    paymentEvents: [],
    refunds: [],
    reviews: [],
    notifications: [],
    favorites: [],
    auditLogs: [],
    otpChallenges: [],
    smsLogs: [],
    restaurantApplications: [],
    lastSyncedAt: new Date().toISOString(),
  };
}

interface DbContextType {
  isReady: boolean;
  loading: boolean;
  error: string | null;
  isCloudBacked: boolean;
  dbSnapshot: MloHubDatabaseSchema;
  hasCompletedOnboarding: boolean;
  onboardingPrefLoaded: boolean;
  user?: UserEntity;
  users: UserEntity[];
  restaurants: RestaurantEntity[];
  reservations: ReservationEntity[];
  orders: Order[];
  customOrders: CustomMealRequestEntity[];
  notifications: NotificationEntity[];
  payments: PaymentTransactionEntity[];
  favorites: string[];
  // Actions
  setOnboardingCompleted: (completed?: boolean) => Promise<void>;
  updateUser: (data: Partial<UserEntity>) => Promise<UserEntity>;
  switchUser: (userId: string) => Promise<UserEntity>;
  toggleFavorite: (restaurantId: string) => Promise<boolean>;
  createReservation: (data: Omit<ReservationEntity, 'id' | 'createdAt'>) => Promise<ReservationEntity>;
  cancelReservation: (id: string) => Promise<boolean>;
  createCustomOrder: (data: Omit<CustomMealRequestEntity, 'id' | 'orderNumber' | 'createdAt' | 'updatedAt'>) => Promise<CustomMealRequestEntity>;
  updateCustomOrder: (id: string, data: Partial<CustomMealRequestEntity>) => Promise<CustomMealRequestEntity | undefined>;
  deleteCustomOrder: (id: string) => Promise<boolean>;
  addReview: (data: Omit<ReviewEntity, 'id' | 'createdAt'>) => Promise<ReviewEntity>;
  resetDatabase: () => Promise<void>;
  exportDatabaseSnapshot: () => string;
  refreshState: () => void;
  retry: () => Promise<void>;
}

const DbContext = createContext<DbContextType | undefined>(undefined);

function mapDomainRestaurantToEntity(r: Restaurant): RestaurantEntity {
  return {
    id: r.id,
    ownerId: r.ownerId || '',
    name: r.name,
    slug: r.slug,
    cuisine: r.cuisine || 'Local',
    description: r.description,
    sellerTier: r.sellerTier || 'BASIC_SELLER',
    rating: r.rating ?? 0,
    reviews: r.reviewsCount || 0,
    reviewsCount: r.reviewsCount || 0,
    price: r.minPriceTzs ? formatTzs(r.minPriceTzs) : '',
    minPrice: r.minPriceTzs || 0,
    maxPrice: r.maxPriceTzs || 0,
    minPriceTzs: r.minPriceTzs || 0,
    maxPriceTzs: r.maxPriceTzs || 0,
    address: r.address || '',
    neighborhood: r.neighborhood || '',
    regionCity: r.regionCity || '',
    distanceKm: r.distanceKm || 0,
    distance: r.distanceKm ? `${r.distanceKm} km` : undefined,
    estimatedPrepTimeMinutes: r.estimatedPrepTimeMinutes || 0,
    time: r.estimatedPrepTimeMinutes ? `${r.estimatedPrepTimeMinutes} mins` : undefined,
    isOpen: r.isOpen ?? false,
    isVerified: r.isVerified ?? false,
    isPublished: r.isPublished ?? false,
    launchStatus: r.launchStatus || (r as any).launch_status || 'PUBLISHED',
    isActive: r.isActive ?? true,
    launchedAt: r.launchedAt,
    isNewOnMloHub: r.isNewOnMloHub === true,
    daysSinceLaunch: r.daysSinceLaunch ?? null,
    isSuspended: r.isSuspended ?? r.verificationStatus === 'SUSPENDED',
    suspensionReason: r.suspensionReason ?? r.archivedReason ?? undefined,
    verificationStatus: r.verificationStatus || 'PENDING_VERIFICATION',
    tinNumber: r.tinNumber,
    businessLicenseNumber: r.businessLicenseNumber,
    payoutPhoneNumber: r.payoutPhoneNumber,
    payoutProvider: r.payoutProvider,
    openingHours: r.openingHours || '',
    closingHours: r.closingHours || '',
    logoUrl: r.logoUrl,
    coverImageUrl: r.coverImageUrl,
    coverCardUrl: (r as any).coverCardUrl,
    foodSpotPhotos: r.foodSpotPhotos || [],
    specialty: r.specialty || r.cuisine || 'Local Cuisine',
    specialistBadge: r.specialistBadge,
    specialistCategory: r.specialistCategory,
    emoji: r.emoji || '🍲',
    tags: r.tags || [],
    supportsOrderAhead: r.supportsOrderAhead ?? false,
    menu: [],
    createdAt: r.createdAt || new Date().toISOString(),
    updatedAt: r.updatedAt,
  };
}

function mapDomainReservationToEntity(r: Reservation): ReservationEntity {
  let mappedStatus: 'pending' | 'confirmed' | 'cancelled' | 'completed' = 'confirmed';
  if (r.status === 'CANCELLED') mappedStatus = 'cancelled';
  else if (r.status === 'PENDING') mappedStatus = 'pending';
  else if (r.status === 'CONFIRMED' || r.status === 'SEATED') mappedStatus = 'confirmed';

  return {
    id: r.id,
    userId: r.customerId,
    restaurantId: r.restaurantId,
    restaurantName: r.restaurantName || 'Restaurant',
    guestsCount: `${r.partySize || 2} Guests`,
    reservationDate: r.reservationDate,
    timeSlot: r.reservationTime,
    address: '',
    depositAmountTzs: r.depositAmountTzs || 0,
    depositOption: r.depositOption || 'deposit_50',
    isDepositPaid: Boolean(r.isDepositPaid),
    depositDueAt: r.depositDueAt,
    areaPreference: r.areaPreference,
    tableName: r.tableName,
    refundEligibility: r.refundEligibility,
    specialNotes: r.customerNote,
    status: mappedStatus,
    createdAt: r.createdAt,
  };
}

function mapDomainCustomMealToEntity(r: CustomMealRequest): CustomMealRequestEntity {
  return {
    id: r.id,
    orderNumber: r.orderNumber,
    userId: r.customerId,
    dishName: r.dishName || r.title || 'Custom Meal',
    restaurantName: 'All Participating Chefs',
    specialInstructions: r.specialInstructions || r.description || '',
    budgetTzs: r.budgetTzs,
    servingsCount: r.servingsCount || r.servings || '1',
    diningOption: (r.diningOption as any) || 'Delivery',
    deliveryAddress: r.deliveryLocation,
    status: 'Pending Confirmation',
    statusMessageEn: r.statusMessageEn || 'Order submitted.',
    statusMessageSw: r.statusMessageSw || 'Agizo limetumwa.',
    paymentStatus: 'UNPAID',
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function mapDomainNotificationToEntity(n: Notification): NotificationEntity {
  return {
    id: n.id,
    userId: n.userId,
    type: (n.type as any) || 'system',
    titleEn: n.titleEn,
    titleSw: n.titleSw,
    messageEn: n.messageEn,
    messageSw: n.messageSw,
    isRead: n.isRead,
    createdAt: n.createdAt,
    timeAgoEn: 'Just now',
    timeAgoSw: 'Sasa hivi',
    data: n.payload,
  };
}

export const DbProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isReady, setIsReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // In test/demo mode initialize with local snapshot; in real mode initialize with clean empty snapshot
  const [dbState, setDbState] = useState<MloHubDatabaseSchema>(() =>
    (process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') && allowLocalFallbacks
      ? require('./db/demoDbAdapter').getDemoDb().getSnapshot()
      : createEmptyDbSnapshot()
  );

  const [cloudRestaurants, setCloudRestaurants] = useState<RestaurantEntity[]>([]);
  const [cloudReservations, setCloudReservations] = useState<ReservationEntity[]>([]);
  const [cloudStandardOrders, setCloudStandardOrders] = useState<Order[]>([]);
  const [cloudOrders, setCloudOrders] = useState<CustomMealRequestEntity[]>([]);
  const cloudCustomOrders = cloudOrders;
  const setCloudCustomOrders = setCloudOrders;
  const [cloudNotifications, setCloudNotifications] = useState<NotificationEntity[]>([]);
  const [cloudUser, setCloudUser] = useState<UserEntity | undefined>(undefined);
  const [onboardingState, setOnboardingState] = useState<boolean>(false);
  const [onboardingPrefLoaded, setOnboardingPrefLoaded] = useState<boolean>(false);
  const [clientFavorites, setClientFavorites] = useState<string[]>([]);

  const isCloud = isSupabaseConfigured();

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if ((process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') && allowLocalFallbacks) {
        // Test / Demo mode: preserve existing local snapshot behavior
        const snapshot = await require('./db/demoDbAdapter').getDemoDb().init();
        setDbState({ ...snapshot });
        setOnboardingPrefLoaded(true);

        if (isCloud) {
          try {
            const restaurants = await RestaurantRepository.list();
            setCloudRestaurants((restaurants || []).map(mapDomainRestaurantToEntity));
            if (snapshot.activeUserId) {
              const reservations = await ReservationRepository.listByCustomer(snapshot.activeUserId);
              setCloudReservations(reservations.map(mapDomainReservationToEntity));

              const standardOrders = await OrderRepository.listByCustomer(snapshot.activeUserId);
              setCloudStandardOrders(standardOrders);

              const orders = await CustomMealRepository.listRequestsForCustomer(snapshot.activeUserId);
              setCloudCustomOrders(orders.map(mapDomainCustomMealToEntity));

              const notifications = await NotificationRepository.listForUser(snapshot.activeUserId);
              setCloudNotifications(notifications.map(mapDomainNotificationToEntity));
            }
          } catch (subErr) {
            log.warn('DbContext [test/demo]: Notice loading user-specific data from Supabase:', subErr);
          }
        }
      } else {
        // Development / Staging / Production mode: Supabase is authoritative
        if (!isSupabaseConfigured()) {
          throw new Error('Supabase client is not configured in this environment.');
        }

        // Skip heavy customer-marketplace preload when opening Admin, Restaurant Portal, or Partner variant
        const path = typeof window !== 'undefined' ? window.location?.pathname || '' : '';
        const variant = getAppPlatformVariant();
        if (
          variant === 'partner' ||
          variant === 'admin' ||
          path.startsWith('/admin') ||
          path.startsWith('/restaurant-portal') ||
          path.startsWith('/partner')
        ) {
          setOnboardingPrefLoaded(true);
          setIsReady(true);
          setLoading(false);
          return;
        }

        // 1. Skip eager full-catalog restaurant preload on Home, Explore, and Admin
        //    (Home & Explore read directly from get_home_feed / get_discovery_feed RPCs).
        const pathname = typeof window !== 'undefined' ? window.location?.pathname || '/' : '';
        const skipCatalogPreload =
          pathname === '/' ||
          pathname === '/explore' ||
          pathname.startsWith('/(tabs)/explore') ||
          pathname.startsWith('/restaurant-portal');
        if (!skipCatalogPreload) {
          const restaurants = await RestaurantRepository.list({ customerVisibleOnly: true });
          setCloudRestaurants((restaurants || []).map(mapDomainRestaurantToEntity));
        }

        // 2. Client preference for onboarding completion
        const onboardingPref = await getClientPreference(ONBOARDING_PREF_KEY);
        if (onboardingPref === 'true') {
          setOnboardingState(true);
        }
        setOnboardingPrefLoaded(true);

        // 3. Current Authenticated Supabase User
        const { data: { user: authUser }, error: authErr } = await supabase.auth.getUser();
        if (
          authErr &&
          authErr.name !== 'AuthSessionMissingError' &&
          !String(authErr.message || '').toLowerCase().includes('auth session missing')
        ) {
          log.warn('[DbContext] Supabase auth.getUser notice:', authErr.message);
        }

        if (authUser?.id) {
          // Derive profile for compatibility user in DbContext
          try {
            const { data: profileRow } = await supabase
              .from('profiles')
              .select('*')
              .eq('id', authUser.id)
              .maybeSingle();

            if (profileRow) {
              const mappedUser: UserEntity = {
                id: profileRow.id,
                fullName: profileRow.full_name || authUser.user_metadata?.full_name || '',
                email: profileRow.email || authUser.email || '',
                phone: profileRow.phone || authUser.phone || '',
                passwordHash: 'sb-external',
                role: (UserRole as any)[profileRow.role] || UserRole.CUSTOMER,
                roles: Array.isArray(profileRow.roles)
                  ? profileRow.roles.map((r: string) => (UserRole as any)[r] || UserRole.CUSTOMER)
                  : [UserRole.CUSTOMER],
                activeRole: (UserRole as any)[profileRow.role] || UserRole.CUSTOMER,
                activeWorkspace: profileRow.active_workspace || 'CUSTOMER',
                location: profileRow.location || '',
                status: profileRow.status || 'ACTIVE',
                language: profileRow.language || profileRow.preferred_language || 'sw',
                createdAt: profileRow.created_at || authUser.created_at,
                updatedAt: profileRow.updated_at,
              };
              setCloudUser(mappedUser);
            } else {
              setCloudUser(undefined);
            }
          } catch (profileErr) {
            log.warn('[DbContext] Notice deriving profile from Supabase:', profileErr);
            setCloudUser(undefined);
          }

          // Fetch authenticated user's reservations, orders, notifications, and favorites (Phase 23)
          const [reservations, standardOrders, customOrders, notifications, favorites] = await Promise.all([
            ReservationRepository.listByCustomer(authUser.id).catch((err) => {
              log.warn('[DbContext] Error loading reservations:', err.message);
              return [];
            }),
            OrderRepository.listByCustomer(authUser.id).catch((err) => {
              log.warn('[DbContext] Error loading standard orders:', err.message);
              return [];
            }),
            CustomMealRepository.listRequestsForCustomer(authUser.id).catch((err) => {
              log.warn('[DbContext] Error loading custom meals:', err.message);
              return [];
            }),
            NotificationRepository.listForUser(authUser.id).catch((err) => {
              log.warn('[DbContext] Error loading notifications:', err.message);
              return [];
            }),
            FavoritesRepository.listFavorites(authUser.id).catch((err) => {
              log.warn('[DbContext] Error loading favorites:', err.message);
              return [];
            }),
          ]);

          setCloudReservations(reservations.map(mapDomainReservationToEntity));
          setCloudStandardOrders(standardOrders);
          setCloudCustomOrders(customOrders.map(mapDomainCustomMealToEntity));
          setCloudNotifications(notifications.map(mapDomainNotificationToEntity));
          setClientFavorites(favorites);
        } else {
          setCloudUser(undefined);
          setCloudReservations([]);
          setClientFavorites([]);
          setCloudStandardOrders([]);
          setCloudCustomOrders([]);
          setCloudNotifications([]);
        }
      }
    } catch (err: any) {
      log.error('DbContext loadData error:', err);
      setError(err?.message || 'Failed to initialize database connection');
    } finally {
      setIsReady(true);
      setLoading(false);
    }
  }, [isCloud]);

  useEffect(() => {
    loadData();

    const unsubDemo = (process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test')
      ? require('./db/demoDbAdapter').subscribeDemoRealtimeEvents(refreshState)
      : () => {};

    const unsubResync = RealtimeService.registerResyncCallback('db_context', () => {
      refreshState();
    });

    return () => {
      unsubDemo();
      unsubResync();
    };
  }, [loadData]);

  const refreshState = () => {
    loadData();
  };

  const setOnboardingCompleted = async (completed: boolean = true): Promise<void> => {
    if ((process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') && allowLocalFallbacks) {
      await require('./db/demoDbAdapter').getDemoDb().setOnboardingCompleted(completed);
      refreshState();
      return;
    }
    // Real mode: client preference only
    await setClientPreference(ONBOARDING_PREF_KEY, String(completed));
    setOnboardingState(completed);
    setOnboardingPrefLoaded(true);
  };

  const updateUser = async (data: Partial<UserEntity>): Promise<UserEntity> => {
    if (!allowLocalFallbacks) {
      const { data: { user: currentAuthUser } } = await supabase.auth.getUser();
      if (!currentAuthUser?.id) {
        throw new Error('Cannot update user profile: no authenticated user found.');
      }

      const updates: any = {
        updated_at: new Date().toISOString(),
      };
      if (data.fullName !== undefined) updates.full_name = data.fullName.trim();
      if (data.phone !== undefined) updates.phone = data.phone.trim();
      if (data.language !== undefined) updates.preferred_language = data.language;

      const { data: updatedRow, error: updateErr } = await supabase
        .from('profiles')
        .update(updates)
        .eq('id', currentAuthUser.id)
        .select('*')
        .single();

      if (updateErr) {
        throw new Error(`Failed to update profile: ${updateErr.message}`);
      }

      const mappedUser: UserEntity = {
        id: updatedRow.id,
        fullName: updatedRow.full_name || '',
        email: updatedRow.email || currentAuthUser.email || '',
        phone: updatedRow.phone || '',
        passwordHash: 'sb-external',
        role: (UserRole as any)[updatedRow.role] || UserRole.CUSTOMER,
        roles: Array.isArray(updatedRow.roles)
          ? updatedRow.roles.map((r: string) => (UserRole as any)[r] || UserRole.CUSTOMER)
          : [UserRole.CUSTOMER],
        activeRole: (UserRole as any)[updatedRow.role] || UserRole.CUSTOMER,
        activeWorkspace: updatedRow.active_workspace || 'CUSTOMER',
        location: updatedRow.location || '',
        status: updatedRow.status || 'ACTIVE',
        language: updatedRow.language || updatedRow.preferred_language || 'sw',
        createdAt: updatedRow.created_at,
        updatedAt: updatedRow.updated_at,
      };

      setCloudUser(mappedUser);
      refreshState();
      return mappedUser;
    }

    // Test/demo fallback:
    if (!(process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') || !allowLocalFallbacks) {
      throw new Error('Local DB profile fallback is disabled outside test/demo mode.');
    }
    const updated = await require('./db/demoDbAdapter').getDemoDb().user.update(data);
    refreshState();
    return updated;
  };

  const switchUser = async (userId: string): Promise<UserEntity> => {
    if (!(process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') || !allowLocalFallbacks) {
      throw new Error('Account switching is disabled in this environment.');
    }
    const switched = await require('./db/demoDbAdapter').getDemoDb().user.switch(userId);
    refreshState();
    return switched;
  };

  const toggleFavorite = async (restaurantId: string): Promise<boolean> => {
    if ((process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') && allowLocalFallbacks) {
      const isFav = await require('./db/demoDbAdapter').getDemoDb().restaurants.toggleFavorite(restaurantId);
      refreshState();
      return isFav;
    }
    const { data: { user: authUser } } = await supabase.auth.getUser();
    if (!authUser?.id) {
      throw new Error('Authentication required to save favorites.');
    }
    const wasFavorite = clientFavorites.includes(restaurantId);
    setClientFavorites((prev) =>
      wasFavorite ? prev.filter((id) => id !== restaurantId) : [...prev, restaurantId]
    );
    try {
      if (wasFavorite) {
        await FavoritesRepository.removeFavorite(authUser.id, restaurantId);
        return false;
      } else {
        await FavoritesRepository.addFavorite(authUser.id, restaurantId);
        return true;
      }
    } catch (err) {
      setClientFavorites((prev) =>
        wasFavorite ? [...prev, restaurantId] : prev.filter((id) => id !== restaurantId)
      );
      throw err;
    }
  };

  const createReservation = async (
    data: Omit<ReservationEntity, 'id' | 'createdAt'>
  ): Promise<ReservationEntity> => {
    if (!allowLocalFallbacks) {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser?.id) {
        throw new Error('Authentication required to create a reservation.');
      }
      throw new Error(
        'Direct table insertion is prohibited. Reservations must be booked via ReservationRepository.createSecure RPC.'
      );
    }

    if (!(process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') || !allowLocalFallbacks) {
      throw new Error('Local DB reservation creation is disabled.');
    }
    const res = await require('./db/demoDbAdapter').getDemoDb().reservations.create(data);
    refreshState();
    return res;
  };

  const cancelReservation = async (id: string): Promise<boolean> => {
    if (!allowLocalFallbacks) {
      const success = await ReservationRepository.cancel(id);
      if (success) {
        setCloudReservations((prev) => prev.map((r) => (r.id === id ? { ...r, status: 'cancelled' } : r)));
      }
      return success;
    }

    if (!(process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') || !allowLocalFallbacks) {
      throw new Error('Local DB reservation cancellation is disabled.');
    }
    const res = await require('./db/demoDbAdapter').getDemoDb().reservations.cancel(id);
    refreshState();
    return res;
  };

  const createCustomOrder = async (
    data: Omit<CustomMealRequestEntity, 'id' | 'orderNumber' | 'createdAt' | 'updatedAt'>
  ): Promise<CustomMealRequestEntity> => {
    if (!allowLocalFallbacks) {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser?.id) {
        throw new Error('Authentication required to create a custom meal request.');
      }
      const created = await CustomMealRepository.createRequest({
        customerId: authUser.id,
        dishName: data.dishName,
        specialInstructions: data.specialInstructions,
        budgetTzs: data.budgetTzs,
        servingsCount: data.servingsCount,
        diningOption: data.diningOption,
        deliveryLocation: data.deliveryAddress || 'Mikocheni',
      });
      const entity = mapDomainCustomMealToEntity(created);
      setCloudCustomOrders((prev) => [entity, ...prev]);
      return entity;
    }

    if (!(process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') || !allowLocalFallbacks) {
      throw new Error('Local DB custom order creation is disabled.');
    }
    const ord = await require('./db/demoDbAdapter').getDemoDb().customOrders.create(data);
    refreshState();
    return ord;
  };

  const updateCustomOrder = async (
    id: string,
    data: Partial<CustomMealRequestEntity>
  ): Promise<CustomMealRequestEntity | undefined> => {
    if (!allowLocalFallbacks) {
      const updated = await CustomMealRepository.updateRequest(id, {
        dishName: data.dishName,
        specialInstructions: data.specialInstructions,
        budgetTzs: data.budgetTzs,
        servingsCount: data.servingsCount,
        diningOption: data.diningOption,
        deliveryLocation: data.deliveryAddress,
      });
      const entity = mapDomainCustomMealToEntity(updated);
      setCloudCustomOrders((prev) => prev.map((o) => (o.id === id ? entity : o)));
      return entity;
    }

    if (!(process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') || !allowLocalFallbacks) {
      throw new Error('Local DB custom order update is disabled.');
    }
    const ord = await require('./db/demoDbAdapter').getDemoDb().customOrders.update(id, data);
    refreshState();
    return ord;
  };

  const deleteCustomOrder = async (id: string): Promise<boolean> => {
    if (!allowLocalFallbacks) {
      const success = await CustomMealRepository.cancelRequest(id);
      if (success) {
        setCloudCustomOrders((prev) => prev.filter((o) => o.id !== id));
      }
      return success;
    }

    if (!(process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') || !allowLocalFallbacks) {
      throw new Error('Local DB custom order deletion is disabled.');
    }
    const res = await require('./db/demoDbAdapter').getDemoDb().customOrders.delete(id);
    refreshState();
    return res;
  };

  const addReview = async (
    data: Omit<ReviewEntity, 'id' | 'createdAt'>
  ): Promise<ReviewEntity> => {
    if (!allowLocalFallbacks) {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser?.id) {
        throw new Error('Authentication required to submit a review.');
      }
      const created = await ReviewRepository.create({
        customerId: authUser.id,
        restaurantId: data.restaurantId,
        overallRating: data.rating,
        comment: data.comment,
      });
      return {
        id: created.id,
        restaurantId: created.restaurantId,
        userId: created.customerId,
        userName: data.userName || authUser.user_metadata?.full_name || 'Customer',
        rating: created.overallRating,
        comment: created.comment || '',
        createdAt: created.createdAt,
      };
    }

    if (!(process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') || !allowLocalFallbacks) {
      throw new Error('Local DB review creation is disabled.');
    }
    const rev = await require('./db/demoDbAdapter').getDemoDb().reviews.create(data);
    refreshState();
    return rev;
  };

  const resetDatabase = async (): Promise<void> => {
    if (!(process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') || !allowLocalFallbacks) {
      throw new Error('Database reset is available only in test/demo mode.');
    }
    await require('./db/demoDbAdapter').getDemoDb().reset();
    refreshState();
  };

  const exportDatabaseSnapshot = (): string => {
    if (!(process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') || !allowLocalFallbacks) {
      return JSON.stringify(
        {
          environment: runtimeConfig.mode,
          isCloudBacked: true,
          restaurantsCount: activeRestaurants.length,
          reservationsCount: activeReservations.length,
          ordersCount: activeStandardOrders.length,
          customOrdersCount: activeCustomOrders.length,
          notificationsCount: activeNotifications.length,
          timestamp: new Date().toISOString(),
        },
        null,
        2
      );
    }
    return JSON.stringify(require('./db/demoDbAdapter').getDemoDb().getSnapshot(), null, 2);
  };

  const activeUser = (process.env.EXPO_PUBLIC_APP_ENV === 'demo' || process.env.EXPO_PUBLIC_APP_ENV === 'test') && allowLocalFallbacks
    ? (dbState.activeUserId
        ? dbState.users.find((u) => u.id === dbState.activeUserId) || require('./db/demoDbAdapter').getDemoDb().user.get()
        : undefined)
    : cloudUser;

  // In real modes, cloud data is authoritative; empty arrays remain empty!
  const activeRestaurants = allowLocalFallbacks ? dbState.restaurants : cloudRestaurants;
  const activeReservations = allowLocalFallbacks ? dbState.reservations : cloudReservations;
  const activeStandardOrders = allowLocalFallbacks ? ((dbState as any).orders || []) : cloudStandardOrders;
  const activeOrders = allowLocalFallbacks ? dbState.customMealRequests : cloudOrders;
  const activeCustomOrders = activeOrders;
  const activeNotifications = allowLocalFallbacks ? dbState.notifications : cloudNotifications;
  const activePayments = allowLocalFallbacks ? dbState.payments : [];
  const activeUsers = allowLocalFallbacks ? dbState.users : (cloudUser ? [cloudUser] : []);
  const activeFavorites = allowLocalFallbacks ? dbState.favorites : clientFavorites;
  const activeOnboarding = allowLocalFallbacks ? !!dbState.hasCompletedOnboarding : onboardingState;

  // Legacy compatibility shape only; not a production source of truth.
  const activeDbSnapshot = allowLocalFallbacks ? dbState : createEmptyDbSnapshot();

  return (
    <DbContext.Provider
      value={{
        isReady,
        loading,
        error,
        isCloudBacked: isCloud,
        dbSnapshot: activeDbSnapshot,
        hasCompletedOnboarding: activeOnboarding,
        onboardingPrefLoaded,
        user: activeUser,
        users: activeUsers,
        restaurants: activeRestaurants,
        reservations: activeReservations,
        orders: activeStandardOrders,
        customOrders: activeCustomOrders,
        notifications: activeNotifications,
        payments: activePayments,
        favorites: activeFavorites,
        setOnboardingCompleted,
        updateUser,
        switchUser,
        toggleFavorite,
        createReservation,
        cancelReservation,
        createCustomOrder,
        updateCustomOrder,
        deleteCustomOrder,
        addReview,
        resetDatabase,
        exportDatabaseSnapshot,
        refreshState,
        retry: loadData,
      }}
    >
      {children}
    </DbContext.Provider>
  );
};

export const useMloHubDB = (): DbContextType => {
  const context = useContext(DbContext);
  if (!context) {
    throw new Error('useMloHubDB must be used within a DbProvider');
  }
  return context;
};
