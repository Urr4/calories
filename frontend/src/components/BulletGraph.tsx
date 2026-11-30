import { Box, Typography } from '@mui/material';
import type { Nutrients, Targets } from '../types';

interface Row {
  label: string;
  value: number;
  target: number;
  unit: string;
  decimals: number;
  pct: number;
  color: string;
  highlight?: boolean;
}

function buildRow(
  label: string,
  unit: string,
  decimals: number,
  value: number,
  target: number,
  color: string,
  highlight = false
): Row {
  return { label, unit, decimals, value, target, color, highlight, pct: target > 0 ? (value / target) * 100 : 0 };
}

const fmt = (v: number, decimals: number) => v.toFixed(decimals).replace('.', ',');

// One bar per nutrient showing its share of the target; the dashed line marks
// 100 %. Actual/target values stand to the right of each bar.
export default function BulletGraph({ values, targets }: { values: Nutrients; targets: Targets }) {
  const rows: Row[] = [
    buildRow('Kalorien', 'kcal', 0, values.calories, targets.calories, '#2e7d32', true),
    buildRow('Kohlenhydrate', 'g', 0, values.carbsG, targets.carbsG, '#0277bd'),
    buildRow('Fett', 'g', 0, values.fatG, targets.fatG, '#f9a825'),
    buildRow('Eiweiß', 'g', 0, values.proteinG, targets.proteinG, '#6a1b9a'),
    buildRow('Salz', 'g', 1, values.saltG, targets.saltG, '#455a64'),
  ];
  const maxPct = Math.max(100, ...rows.map((r) => r.pct)) * 1.05;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, py: 0.5 }}>
      {rows.map((r) => {
        const h = r.highlight;
        return (
          <Box
            key={r.label}
            sx={{
              display: 'grid',
              gridTemplateColumns: '92px 1fr 104px',
              alignItems: 'center',
              columnGap: 1,
              ...(h && { bgcolor: 'action.hover', borderRadius: 1, px: 1, py: 0.75, mx: -1 }),
            }}
          >
            <Typography variant={h ? 'subtitle2' : 'caption'} fontWeight={h ? 700 : 400}>
              {r.label}
            </Typography>
            <Box sx={{ position: 'relative', height: h ? 22 : 14, bgcolor: 'action.selected', borderRadius: 1 }}>
              <Box
                sx={{
                  width: `${Math.min(r.pct / maxPct, 1) * 100}%`,
                  height: '100%',
                  borderRadius: 1,
                  bgcolor: r.pct > 100 ? '#ed6c02' : r.color,
                }}
              />
              <Box
                sx={{
                  position: 'absolute',
                  top: -2,
                  bottom: -2,
                  left: `${(100 / maxPct) * 100}%`,
                  borderLeft: '2px dashed #333',
                }}
              />
            </Box>
            <Typography
              variant={h ? 'subtitle2' : 'caption'}
              fontWeight={h ? 700 : 400}
              color={h ? 'text.primary' : 'text.secondary'}
              sx={{ textAlign: 'right', whiteSpace: 'nowrap' }}
            >
              {fmt(r.value, r.decimals)} / {fmt(r.target, r.decimals)} {r.unit}
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}
