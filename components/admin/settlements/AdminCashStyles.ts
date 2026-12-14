import { StyleSheet } from 'react-native';
import { ThemeColors } from '../../../theme/palettes';
import { Typography } from '../../../theme/typography';

export const createAdminCashStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { gap: 14 },
    card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 10 },
    rowBetween: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
    sectionTitle: { fontSize: Typography.body.fontSize, fontWeight: '800', color: colors.textPrimary },
    subText: { fontSize: Typography.caption.fontSize, color: colors.textSecondary },
    toggleBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.appBackground },
    toggleBtnActive: { backgroundColor: colors.success, borderColor: colors.success },
    toggleText: { fontSize: Typography.caption.fontSize, fontWeight: '800', color: colors.textPrimary },
    toggleTextActive: { color: colors.white },
    ageingRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    ageingBox: { flexGrow: 1, flexBasis: 110, backgroundColor: colors.appBackground, borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 10 },
    ageingLabel: { fontSize: Typography.metadata.fontSize, color: colors.textSecondary, fontWeight: '600' },
    ageingVal: { fontSize: Typography.bodySmall.fontSize, color: colors.textPrimary, fontWeight: '800', marginTop: 4 },
    listItem: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
    itemTitle: { fontSize: Typography.bodySmall.fontSize, fontWeight: '700', color: colors.textPrimary },
    itemMeta: { fontSize: Typography.metadata.fontSize, color: colors.textSecondary },
    dangerTag: { fontSize: Typography.metadata.fontSize, fontWeight: '800', color: colors.danger },
    actionBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: colors.primary },
    actionBtnText: { fontSize: Typography.caption.fontSize, fontWeight: '700', color: colors.primary },
    center: { padding: 32, alignItems: 'center' },
  });
