import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box,
  Card,
  Button,
  CardContent,
  Chip,
  Dialog,
  Snackbar,
  Alert,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  List,
  ListItem,
  ListItemText,
  TextField,
  Typography,
} from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteIcon from '@mui/icons-material/Delete';
import PieChartIcon from '@mui/icons-material/PieChart';
import { errorMessage, mealsApi } from '../api/client';
import { addDays, formatDate, toDateString } from '../dates';
import type { Meal, MealItem, Targets } from '../types';
import BulletGraph from '../components/BulletGraph';
import MealInput from '../components/MealInput';
import { nutrientLine, sumNutrients } from '../nutrients';

interface Props {
  date: string;
  onDateChange: (date: string) => void;
  targets: Targets;
}

export default function DayPage({ date, onDateChange, targets }: Props) {
  const [meals, setMeals] = useState<Meal[]>([]);
  const [editing, setEditing] = useState<{ mealId: string; item: MealItem } | null>(null);
  const [editQty, setEditQty] = useState('');
  const [copied, setCopied] = useState<{ text: string; ok: boolean } | null>(null);
  const [portionMeal, setPortionMeal] = useState<Meal | null>(null);
  const [portion, setPortion] = useState('');
  const [portionError, setPortionError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  const load = useCallback(() => {
    mealsApi.list(date).then(setMeals);
  }, [date]);

  useEffect(load, [load]);

  const total = useMemo(() => sumNutrients(meals), [meals]);

  const remove = async (id: string) => {
    await mealsApi.remove(id);
    load();
  };

  const today = toDateString(new Date());

  const copyToToday = async (m: Meal) => {
    try {
      await mealsApi.copy(m.id, today);
      setCopied({ text: `„${m.text}“ nach heute kopiert.`, ok: true });
    } catch (err) {
      setCopied({ text: errorMessage(err, 'Kopieren fehlgeschlagen.'), ok: false });
    }
  };

  const openEdit = (mealId: string, item: MealItem) => {
    setEditing({ mealId, item });
    setEditQty(String(Math.round(item.quantityG * 10) / 10));
    setEditError(null);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const q = Number(editQty.replace(',', '.'));
    if (!(q > 0)) return setEditError('Bitte eine Menge größer als 0 eingeben.');
    try {
      await mealsApi.updateItem(editing.mealId, editing.item.id, q);
      setEditing(null);
      load();
    } catch (err) {
      setEditError(errorMessage(err, 'Speichern fehlgeschlagen.'));
    }
  };

  const openPortion = (m: Meal) => {
    setPortionMeal(m);
    setPortion(String(m.portion));
    setPortionError(null);
  };

  // Accepts "0,75", "0.75" and fractions like "3/4".
  const parsePortion = (s: string): number => {
    const [a, b] = s.replace(',', '.').split('/');
    return b === undefined ? Number(a) : Number(a) / Number(b);
  };

  const savePortion = async () => {
    if (!portionMeal) return;
    const f = parsePortion(portion);
    if (!(f > 0) || !Number.isFinite(f)) return setPortionError('Bitte einen Anteil größer als 0 eingeben, z.B. 0,75 oder 3/4.');
    try {
      await mealsApi.setPortion(portionMeal.id, f);
      setPortionMeal(null);
      load();
    } catch (err) {
      setPortionError(errorMessage(err, 'Speichern fehlgeschlagen.'));
    }
  };

  const removeItem = async () => {
    if (!editing) return;
    try {
      await mealsApi.removeItem(editing.mealId, editing.item.id);
      setEditing(null);
      load();
    } catch (err) {
      setEditError(errorMessage(err, 'Löschen fehlgeschlagen.'));
    }
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1, pt: 1 }}>
        <IconButton onClick={() => onDateChange(addDays(date, -1))} aria-label="Vorheriger Tag">
          <ChevronLeftIcon />
        </IconButton>
        <Box sx={{ textAlign: 'center' }}>
          <Typography variant="subtitle1" fontWeight={600}>{formatDate(date)}</Typography>
          <TextField
            type="date"
            size="small"
            value={date}
            onChange={(e) => e.target.value && onDateChange(e.target.value)}
            variant="standard"
          />
        </Box>
        <IconButton onClick={() => onDateChange(addDays(date, 1))} aria-label="Nächster Tag">
          <ChevronRightIcon />
        </IconButton>
      </Box>

      <MealInput date={date} onSaved={load} />

      <Card sx={{ mx: 2, mb: 2 }}>
        <CardContent sx={{ pb: '8px !important' }}>
          <Typography variant="subtitle2">Soll/Ist</Typography>
          <BulletGraph values={total} targets={targets} />
        </CardContent>
      </Card>

      <Card sx={{ mx: 2, mb: 2 }}>
        <CardContent>
          <Typography variant="subtitle2">Summe des Tages</Typography>
          <Typography variant="body2" color="text.secondary">{nutrientLine(total)}</Typography>
        </CardContent>
      </Card>

      <Typography variant="subtitle2" sx={{ px: 2 }}>Mahlzeiten</Typography>
      {meals.length === 0 && (
        <Typography variant="body2" color="text.secondary" sx={{ px: 2, py: 1 }}>
          Noch nichts eingetragen.
        </Typography>
      )}
      <List>
        {meals.map((m) => (
          <ListItem
            key={m.id}
            divider
            secondaryAction={
              <IconButton edge="end" aria-label="Löschen" onClick={() => remove(m.id)}>
                <DeleteIcon />
              </IconButton>
            }
          >
            <ListItemText
              primary={m.kind === 'dish' ? `${m.text} (Gericht)` : m.text}
              slotProps={{ secondary: { component: 'div' } }}
              secondary={
                <>
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, my: 0.5 }}>
                    {m.items.map((i) => (
                      <Chip
                        key={i.id}
                        size="small"
                        color="primary"
                        variant={i.estimated ? 'filled' : 'outlined'}
                        title={i.estimated ? 'Menge geschätzt – zum Korrigieren antippen' : undefined}
                        onClick={() => openEdit(m.id, i)}
                        label={`${i.estimated ? '~' : ''}${Math.round(i.quantityG)} g ${i.name} · ${Math.round(i.calories)} kcal`}
                      />
                    ))}
                  </Box>
                  {nutrientLine(m)}
                  <Box sx={{ mt: 0.5 }}>
                    <Button size="small" startIcon={<PieChartIcon />} onClick={() => openPortion(m)}>
                      {m.portion === 1 ? 'Anteil ändern' : `Anteil ändern (${Math.round(m.portion * 100) / 100}×)`}
                    </Button>
                  </Box>
                  {date !== today && (
                    <Box sx={{ mt: 0.5 }}>
                      <Button size="small" startIcon={<ContentCopyIcon />} onClick={() => copyToToday(m)}>
                        Nach heute kopieren
                      </Button>
                    </Box>
                  )}
                </>
              }
            />
          </ListItem>
        ))}
      </List>
      <Snackbar open={!!copied} autoHideDuration={4000} onClose={() => setCopied(null)}>
        <Alert severity={copied?.ok === false ? 'error' : 'success'} variant="filled" onClose={() => setCopied(null)} sx={{ width: '100%' }}>
          {copied?.text}
        </Alert>
      </Snackbar>
      <Dialog open={!!portionMeal} onClose={() => setPortionMeal(null)} fullWidth maxWidth="xs">
        <DialogTitle>Anteil von „{portionMeal?.text}“</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            fullWidth
            label="Anteil (z.B. 0,75 oder 3/4)"
            value={portion}
            onChange={(e) => setPortion(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && savePortion()}
            error={!!portionError}
            helperText={portionError ?? 'Bezogen auf die eingetragene Menge (1 = alles): 2 ergibt doppelt, danach 3 ergibt dreifach.'}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPortionMeal(null)}>Abbrechen</Button>
          <Button variant="contained" onClick={savePortion}>Speichern</Button>
        </DialogActions>
      </Dialog>
      <Dialog open={!!editing} onClose={() => setEditing(null)} fullWidth maxWidth="xs">
        <DialogTitle>{editing?.item.name}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            fullWidth
            label="Menge (g)"
            value={editQty}
            onChange={(e) => setEditQty(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
            error={!!editError}
            helperText={editError ?? 'Nährwerte werden entsprechend angepasst.'}
            slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          />
        </DialogContent>
        <DialogActions>
          <Button color="error" onClick={removeItem} sx={{ mr: 'auto' }}>Zutat entfernen</Button>
          <Button onClick={() => setEditing(null)}>Abbrechen</Button>
          <Button variant="contained" onClick={saveEdit}>Speichern</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
