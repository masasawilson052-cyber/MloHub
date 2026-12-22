import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  Award,
  Banknote,
  Bell,
  BellOff,
  Bike,
  Briefcase,
  Calendar,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Circle,
  Clock,
  Coffee,
  Compass,
  Copy,
  CreditCard,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FileText,
  Fish,
  Flame,
  Gift,
  Globe,
  Heart,
  HelpCircle,
  Home,
  Hourglass,
  Image as LucideImage,
  Info,
  Lock,
  Mail,
  Map as LucideMap,
  MapPin,
  Megaphone,
  MessageCircle,
  Minus,
  Moon,
  MoreHorizontal,
  Navigation,
  PauseCircle,
  Pencil,
  Phone,
  Pizza,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Sandwich,
  Search,
  Send,
  Share2,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  Sun,
  Tablet,
  Tag,
  Trash2,
  User,
  Users,
  Utensils,
  UtensilsCrossed,
  Wallet,
  WifiOff,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import {
  FILLED_ICON_NAMES,
  getCuisineIconName,
  getIconStrokeWidth,
  ICON_MAP,
  resolveIconName,
  type IconName,
  type LucideIconKey,
} from '../../theme/icons';

export { ICON_MAP, getCuisineIconName, getIconStrokeWidth, resolveIconName };
export type { IconName };

const LUCIDE_COMPONENTS: Record<LucideIconKey, LucideIcon> = {
  MapPin,
  Star,
  Bike,
  ShoppingBag,
  Utensils,
  ShieldCheck,
  Banknote,
  Wallet,
  Clock,
  Phone,
  Mail,
  Search,
  Heart,
  ShoppingCart,
  Check,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Info,
  X,
  ArrowLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Store,
  UtensilsCrossed,
  Sandwich,
  Coffee,
  Flame,
  Fish,
  Pizza,
  Bell,
  User,
  Globe,
  Sun,
  Trash2,
  Moon,
  SlidersHorizontal,
  ArrowUpDown,
  RefreshCw,
  Share2,
  HelpCircle,
  Home,
  Receipt,
  Calendar,
  Sparkles,
  Plus,
  Minus,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Camera,
  Image: LucideImage,
  Copy,
  Send,
  Download,
  WifiOff,
  MessageCircle,
  FileText,
  Tag,
  Gift,
  Award,
  CreditCard,
  PauseCircle,
  Megaphone,
  Navigation,
  Compass,
  Crosshair,
  Map: LucideMap,
  Briefcase,
  Users,
  Printer,
  MoreHorizontal,
  Hourglass,
  Circle,
  CheckCheck,
  Pencil,
  Tablet,
  BellOff,
};

export interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
  active?: boolean;
  strokeWidth?: number;
  style?: StyleProp<ViewStyle>;
}

export const Icon: React.FC<IconProps> = ({
  name,
  size = 20,
  color,
  active = false,
  strokeWidth,
  style,
}) => {
  const { colors } = useTheme();
  const lucideKey = ICON_MAP[name];
  const LucideComponent = LUCIDE_COMPONENTS[lucideKey];
  const resolvedColor = color || colors.textPrimary;
  const resolvedStroke = strokeWidth ?? getIconStrokeWidth(size);
  const shouldFill = active || FILLED_ICON_NAMES.has(name);

  const el = (
    <LucideComponent
      size={size}
      color={resolvedColor}
      strokeWidth={resolvedStroke}
      fill={shouldFill && name !== 'checkFilled' ? resolvedColor : 'none'}
    />
  );

  if (style) {
    return <View style={style}>{el}</View>;
  }
  return el;
};
