import { Box, Typography } from '@mui/material';
import type { Nutrients, TargetAmounts, Targets } from '../types';

interface Row {
  label: string;
  value: number;
  min: number;
  ideal: number;
  max: number;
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
  key: keyof TargetAmounts,
  targets: Targets,
  color: string,
  highlight = false
): Row {
  const { min, ideal, max } = { min: targets.min[key], ideal: targets.ideal[key], max: targets.max[key] };
  return { label, unit, decimals, value, min, ideal, max, color, highlight, pct: ideal > 0 ? (value / ideal) * 100 : 0 };
}

const pctOf = (r: Row, v: number) => (r.ideal > 0 ? (v / r.ideal) * 100 : 0);

const fmt = (v: number, decimals: number) => v.toFixed(decimals).replace('.', ',');

// One bar per nutrient showing its share of the ideal value. Three markers
// show the scale: Min (dotted), Ideal (dashed, 100 %) and Max (solid). Below Min
// the bar is faded, above Max it turns orange. Actual/ideal values stand to the
// right of each bar, Min and Max below them.
export default function BulletGraph({ values, targets }: { values: Nutrients; targets: Targets }) {
  const rows: Row[] = [
    buildRow('Kalorien', 'kcal', 0, values.calories, 'calories', targets, '#2e7d32', true),
    buildRow('Kohlenhydrate', 'g', 0, values.carbsG, 'carbsG', targets, '#0277bd'),
    buildRow('Fett', 'g', 0, values.fatG, 'fatG', targets, '#f9a825'),
    buildRow('Eiweiß', 'g', 0, values.proteinG, 'proteinG', targets, '#6a1b9a'),
    buildRow('Salz', 'g', 1, values.saltG, 'saltG', targets, '#455a64'),
  ];
  const maxPct = Math.max(...rows.map((r) => Math.max(pctOf(r, r.max), r.pct))) * 1.05;
  const left = (pct: number) => `${(pct / maxPct) * 100}%`;
  const marker = (r: Row, v: number, style: string, title: string) => (
    <Box
      title={`${title}: ${fmt(v, r.decimals)} ${r.unit}`}
      sx={{ position: 'absolute', top: -2, bottom: -2, left: left(pctOf(r, v)), borderLeft: `2px ${style} #333` }}
    />
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, py: 0.5 }}>
      {rows.map((r) => {
        const h = r.highlight;
        return (
          <Box
            key={r.label}
            sx={{
              display: 'grid',
              gridTemplateColumns: '92px 1fr 112px',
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
                  bgcolor: r.value > r.max ? '#ed6c02' : r.color,
                  opacity: r.value < r.min ? 0.5 : 1,
                }}
              />
              {marker(r, r.min, 'dotted', 'Min')}
              {marker(r, r.ideal, 'dashed', 'Ideal')}
              {marker(r, r.max, 'solid', 'Max')}
            </Box>
            <Typography
              variant={h ? 'subtitle2' : 'caption'}
              fontWeight={h ? 700 : 400}
              color={h ? 'text.primary' : 'text.secondary'}
              sx={{ textAlign: 'right', whiteSpace: 'nowrap' }}
            >
              {fmt(r.value, r.decimals)} / {fmt(r.ideal, r.decimals)} {r.unit}
              <Typography component="div" variant="caption" color="text.secondary" fontSize={10}>
                Min {fmt(r.min, r.decimals)} · Max {fmt(r.max, r.decimals)}
              </Typography>
            </Typography>
          </Box>
        );
      })}
    </Box>
  );
}
