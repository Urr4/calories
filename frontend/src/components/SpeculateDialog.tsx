import { useEffect, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { errorMessage, mealsApi, targetsApi } from '../api/client';
import type { MealPreview, Nutrients, ParsedItem, TargetAmounts, Targets } from '../types';

interface Props {
  date: string;
  items: ParsedItem[];
  onEnter: () => void;
  onClose: () => void;
}

const ROWS: { key: keyof Nutrients & keyof TargetAmounts; label: string; unit: string; d: number }[] = [
  { key: 'calories', label: 'Kalorien', unit: 'kcal', d: 0 },
  { key: 'fatG', label: 'Fett', unit: 'g', d: 1 },
  { key: 'carbsG', label: 'Kohlenhydrate', unit: 'g', d: 1 },
  { key: 'proteinG', label: 'Eiweiß', unit: 'g', d: 1 },
  { key: 'saltG', label: 'Salz', unit: 'g', d: 2 },
];

const f = (v: number, d: number) => v.toFixed(d).replace('.', ',');

// "Spekulier": shows what was recognized and how today's nutrients would change, without saving.
export default function SpeculateDialog({ date, items, onEnter, onClose }: Props) {
  const [preview, setPreview] = useState<MealPreview | null>(null);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      mealsApi.preview(date, items.map((i) => ({ ingredientId: i.ingredient?.id, name: i.name, quantityG: i.quantityG, state: i.state }))),
      targetsApi.get(),
    ])
      .then(([p, t]) => { if (!cancelled) { setPreview(p); setTargets(t); } })
      .catch((err) => { if (!cancelled) setError(errorMessage(err, 'Vorschau fehlgeschlagen.')); });
    return () => { cancelled = true; };
  }, [date, items]);

  const unknown = preview?.items.filter((i) => !i.known) ?? [];

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle>Spekulier</DialogTitle>
      <DialogContent>
        {error && <Alert severity="error">{error}</Alert>}
        {!preview && !error && <Box sx={{ textAlign: 'center', py: 3 }}><CircularProgress /></Box>}
        {preview && targets && (
          <>
            <Typography variant="subtitle2">Erkannt</Typography>
            <Table size="small" sx={{ mb: 2 }}>
              <TableBody>
                {preview.items.map((i, idx) => (
                  <TableRow key={idx}>
                    <TableCell>{Math.round(i.quantityG)} g {i.name}{i.note ? ` (${i.note})` : ''}</TableCell>
                    <TableCell align="right">
                      {i.known ? `${f(i.calories ?? 0, 0)} kcal` : 'noch nicht erfasst'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {unknown.length > 0 && (
              <Alert severity="info" sx={{ mb: 2 }}>
                {unknown.map((i) => i.name).join(', ')} {unknown.length > 1 ? 'sind' : 'ist'} noch nicht erfasst und fehlt in der Rechnung.
              </Alert>
            )}
            <Typography variant="subtitle2">Heute ({date})</Typography>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Nährwert</TableCell>
                  <TableCell align="right">Bisher</TableCell>
                  <TableCell align="right">Mahlzeit</TableCell>
                  <TableCell align="right">Danach</TableCell>
                  <TableCell align="right">Ideal</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {ROWS.map(({ key, label, unit, d }) => {
                  const after = preview.day[key] + preview.total[key];
                  const over = after > targets.max[key];
                  return (
                    <TableRow key={key}>
                      <TableCell>{label}</TableCell>
                      <TableCell align="right">{f(preview.day[key], d)}</TableCell>
                      <TableCell align="right">+{f(preview.total[key], d)}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, color: over ? 'warning.main' : undefined }}>{f(after, d)} {unit}</TableCell>
                      <TableCell align="right">{f(targets.ideal[key], d)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Schließen</Button>
        <Button variant="contained" onClick={onEnter} disabled={!preview}>Eintragen</Button>
      </DialogActions>
    </Dialog>
  );
}
