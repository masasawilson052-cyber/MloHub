import React, { useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { Icon } from './Icon';
import { useThemedStyles } from '../../hooks/useThemedStyles';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors } from '../../theme/palettes';
import { Spacing } from '../../theme/spacing';
import { Radii } from '../../theme/radius';
import { Typography } from '../../theme/typography';

export interface DataTableColumn<T> {
  key: keyof T & string;
  label: string;
  sortable?: boolean;
  align?: 'left' | 'right';
  render?: (row: T) => React.ReactNode;
}

export interface DataTableProps<T extends { id: string }> {
  columns: DataTableColumn<T>[];
  rows: T[];
  pageSize?: number;
  emptyLabel?: string;
}

export function DataTable<T extends { id: string }>({
  columns,
  rows,
  pageSize = 10,
  emptyLabel = 'No rows',
}: DataTableProps<T>) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);
  const [page, setPage] = useState(0);

  const sorted = useMemo(() => {
    if (!sortKey) return rows;
    return [...rows].sort((a, b) => {
      const av = (a as any)[sortKey];
      const bv = (b as any)[sortKey];
      if (av === bv) return 0;
      const cmp = typeof av === 'number' && typeof bv === 'number'
        ? av - bv
        : String(av ?? '').localeCompare(String(bv ?? ''));
      return sortAsc ? cmp : -cmp;
    });
  }, [rows, sortKey, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const visible = sorted.slice(safePage * pageSize, (safePage + 1) * pageSize);

  const handleSort = (key: string) => {
    if (sortKey === key) setSortAsc((p) => !p);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
    setPage(0);
  };

  return (
    <View style={styles.container}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={styles.tableWrap}>
          <View style={styles.headerRow}>
            {columns.map((col) => (
              <TouchableOpacity
                key={col.key}
                style={[styles.cell, col.align === 'right' ? styles.cellRight : null]}
                disabled={!col.sortable}
                onPress={() => col.sortable && handleSort(col.key)}
                accessibilityRole="button"
                accessibilityLabel={col.label}
              >
                <Text style={styles.headerText}>{col.label}</Text>
                {col.sortable && sortKey === col.key ? (
                  <Icon name={sortAsc ? 'chevronUp' : 'chevronDown'} size={14} color={colors.primary} />
                ) : null}
              </TouchableOpacity>
            ))}
          </View>

          {visible.length === 0 ? (
            <View style={styles.emptyRow}>
              <Text style={styles.emptyText}>{emptyLabel}</Text>
            </View>
          ) : (
            visible.map((row) => (
              <View key={row.id} style={styles.dataRow}>
                {columns.map((col) => (
                  <View
                    key={col.key}
                    style={[styles.cell, col.align === 'right' ? styles.cellRight : null]}
                  >
                    {col.render ? (
                      col.render(row)
                    ) : (
                      <Text style={styles.cellText}>{String((row as any)[col.key] ?? '')}</Text>
                    )}
                  </View>
                ))}
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {totalPages > 1 && (
        <View style={styles.pager}>
          <TouchableOpacity
            style={styles.pageBtn}
            disabled={safePage === 0}
            onPress={() => setPage((p) => Math.max(0, p - 1))}
            accessibilityRole="button"
            accessibilityLabel="Previous page"
          >
            <Icon name="back" size={16} color={safePage === 0 ? colors.textMuted : colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.pageLabel}>
            {safePage + 1} / {totalPages}
          </Text>
          <TouchableOpacity
            style={styles.pageBtn}
            disabled={safePage >= totalPages - 1}
            onPress={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            accessibilityRole="button"
            accessibilityLabel="Next page"
          >
            <Icon
              name="chevronRight"
              size={16}
              color={safePage >= totalPages - 1 ? colors.textMuted : colors.textPrimary}
            />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: Radii.lg,
      backgroundColor: colors.surface,
      overflow: 'hidden',
    },
    tableWrap: { minWidth: '100%' },
    headerRow: {
      flexDirection: 'row',
      backgroundColor: colors.surfaceMuted,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    dataRow: {
      flexDirection: 'row',
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    cell: {
      minWidth: 110,
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
    },
    cellRight: { justifyContent: 'flex-end' },
    headerText: { ...Typography.label, color: colors.textSecondary },
    cellText: { ...Typography.body, color: colors.textPrimary },
    emptyRow: { padding: Spacing.lg, alignItems: 'center' },
    emptyText: { ...Typography.body, color: colors.textMuted },
    pager: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: Spacing.sm,
      padding: Spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    pageBtn: {
      width: 36,
      height: 36,
      borderRadius: Radii.md,
      backgroundColor: colors.surfaceInteractive,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pageLabel: { ...Typography.caption, color: colors.textSecondary },
  });
