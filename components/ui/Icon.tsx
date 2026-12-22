import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Banknote,
  Bell,
  Bike,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Coffee,
  Fish,
  Flame,
  Globe,
  Heart,
  HelpCircle,
  Home,
  Info,
  Mail,
  MapPin,
  Minus,
  Moon,
  Phone,
  Pizza,
  Plus,
  Receipt,
  RefreshCw,
  Sandwich,
  Search,
  Share2,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Star,
  Store,
  Sun,
  Trash2,
  User,
  Utensils,
  UtensilsCrossed,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import {
  FILLED_ICON_NAMES,
  getCuisineIconName,
  getIconStrokeWidth,
  ICON_MAP,
  type IconName,
  type LucideIconKey,
} from '../../theme/icons';

export { ICON_MAP, getCuisineIconName, getIconStrokeWidth };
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
};

export interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
  active?: boolean;
  strokeWidth?: number;
}

export const Icon: React.FC<IconProps> = ({
  name,
  size = 20,
  color,
  active = false,
  strokeWidth,
}) => {
  const { colors } = useTheme();
  const lucideKey = ICON_MAP[name];
  const LucideComponent = LUCIDE_COMPONENTS[lucideKey];
  const resolvedColor = color || colors.textPrimary;
  const resolvedStroke = strokeWidth ?? getIconStrokeWidth(size);
  const shouldFill = active || FILLED_ICON_NAMES.has(name);

  return (
    <LucideComponent
      size={size}
      color={resolvedColor}
      strokeWidth={resolvedStroke}
      fill={shouldFill && name !== 'checkFilled' ? resolvedColor : 'none'}
    />
  );
};
