import { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import type { BarcodeProduct, NutrientsPer100g } from '../types';

const FIELDS: [keyof NutrientsPer100g, string][] = [
  ['caloriesPer100g', 'kcal'],
  ['fatPer100g', 'Fett (g)'],
  ['carbsPer100g', 'Kohlenhydrate (g)'],
  ['proteinPer100g', 'Eiweiß (g)'],
  ['saltPer100g', 'Salz (g)'],
];

interface Props {
  product: BarcodeProduct;
  ingredientName: string;
  busy?: boolean;
  error?: string | null;
  onConfirm: (values: NutrientsPer100g & { fiberPer100g?: number | null }) => void;
  onRescan: () => void;
}

// Shows what was read for a scanned barcode so it can be compared with the
// package and corrected before it is stored.
export default function BarcodeConfirmDialog({ product, ingredientName, busy, error, onConfirm, onRescan }: Props) {
  const [values, setValues] = useState(
    Object.fromEntries(FIELDS.map(([k]) => [k, String(product[k])])) as Record<keyof NutrientsPer100g, string>
  );
  const [fiber, setFiber] = useState(product.fiberPer100g != null ? String(product.fiberPer100g) : '');
  const fiberNum = fiber.trim() === '' ? null : Number(fiber.replace(',', '.'));
  const fiberOk = fiberNum === null || (Number.isFinite(fiberNum) && fiberNum >= 0);
  const parsed = Object.fromEntries(FIELDS.map(([k]) => [k, Number(values[k].replace(',', '.'))])) as unknown as NutrientsPer100g;
  const valid = fiberOk && FIELDS.every(([k]) => values[k].trim() !== '' && parsed[k] >= 0);

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onRescan}>
      <DialogTitle>Gescanntes Produkt prüfen</DialogTitle>
      <DialogContent>
        <Stack direction="row" spacing={2} sx={{ mb: 1.5 }}>
          {product.imageUrl && (
            <Box component="img" src={product.imageUrl} alt="" sx={{ width: 72, height: 72, objectFit: 'contain' }} />
          )}
          <Box>
            <Typography fontWeight={600}>{product.name}</Typography>
            <Typography variant="body2" color="text.secondary">
              {[product.brand, product.barcode].filter(Boolean).join(' · ')}
            </Typography>
            <Typography variant="body2" color="text.secondary">wird gespeichert als „{ingredientName}“</Typography>
          </Box>
        </Stack>
        {product.warnings.map((w) => (
          <Alert key={w} severity="warning" sx={{ mb: 1 }}>{w}</Alert>
        ))}
        {error && <Alert severity="error" sx={{ mb: 1 }}>{error}</Alert>}
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Nährwerte je 100 g. Bitte mit der Packung vergleichen und bei Abweichung ändern.
        </Typography>
        <Stack spacing={1.5}>
          {FIELDS.map(([k, label]) => (
            <TextField
              key={k}
              size="small"
              label={label}
              value={values[k]}
              onChange={(e) => setValues({ ...values, [k]: e.target.value })}
              error={values[k].trim() === '' || parsed[k] < 0 || Number.isNaN(parsed[k])}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
            />
          ))}
          <TextField
            size="small"
            label="Ballaststoffe (g, optional)"
            value={fiber}
            onChange={(e) => setFiber(e.target.value)}
            error={!fiberOk}
            helperText={fiber.trim() === '' ? 'Nicht angegeben – wird beim Verwenden erfragt' : undefined}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onRescan} disabled={busy}>Erneut scannen</Button>
        <Button variant="contained" disabled={busy || !valid} onClick={() => onConfirm({ ...parsed, fiberPer100g: fiberNum })}>OK</Button>
      </DialogActions>
    </Dialog>
  );
}
