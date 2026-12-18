import type {
  AuthSessionResponse,
  LoginDTO,
  RegisterCustomerDTO,
  RestaurantEntity,
  RestaurantMembershipEntity,
} from '../../db/types';
import { DemoAuthAdapter } from '../../services/demo/DemoAuthAdapter';
import { RealtimeEventEngine } from '../../db/realtime/eventEngine';

export function demoResolveMemberships(userId: string, email: string): RestaurantMembershipEntity[] {
  return DemoAuthAdapter.resolveMemberships(userId, email);
}

export function demoResolveActiveRestaurant(restaurantId: string): RestaurantEntity | null {
  return DemoAuthAdapter.resolveActiveRestaurant(restaurantId);
}

export function demoSyncActiveUserId(userId: string): void {
  const db = DemoAuthAdapter.getSnapshot();
  db.activeUserId = userId;
}

export function demoBroadcastSession(activeUserId: string | null): void {
  RealtimeEventEngine.broadcast('auth:session', { activeUserId });
}

export async function demoFallbackBootstrap() {
  return DemoAuthAdapter.fallbackBootstrap();
}

export async function demoLogout(token: string): Promise<void> {
  await DemoAuthAdapter.logout(token);
}

export function demoLookupEmailByPhone(emailOrPhone: string): string | null {
  const db = DemoAuthAdapter.getSnapshot();
  const cleanInput = emailOrPhone.replace(/[^0-9]/g, '');
  const matched = db.users?.find((u: any) => u.phone.replace(/[^0-9]/g, '') === cleanInput);
  return matched?.email ? matched.email.toLowerCase() : null;
}

export async function demoLogin(dto: LoginDTO): Promise<AuthSessionResponse> {
  return DemoAuthAdapter.login(dto);
}

export async function demoRegisterCustomer(dto: RegisterCustomerDTO): Promise<AuthSessionResponse> {
  return DemoAuthAdapter.registerCustomer(dto);
}

export async function demoSwitchUser(userId: string) {
  return DemoAuthAdapter.switchUser(userId);
}
