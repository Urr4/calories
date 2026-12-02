import { useEffect, useState } from 'react';
import {
  AppBar,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  CssBaseline,
  IconButton,
  Menu,
  MenuItem,
  Paper,
  ThemeProvider,
  Toolbar,
  Typography,
} from '@mui/material';
import TodayIcon from '@mui/icons-material/Today';
import DateRangeIcon from '@mui/icons-material/DateRange';
import KitchenIcon from '@mui/icons-material/Kitchen';
import SettingsIcon from '@mui/icons-material/Settings';
import theme from './theme';
import { targetsApi } from './api/client';
import { toDateString } from './dates';
import type { Targets } from './types';
import DayPage from './pages/DayPage';
import PeriodPage from './pages/PeriodPage';
import IngredientsPage from './pages/IngredientsPage';
import TargetsDialog from './components/TargetsDialog';
import OffConfigDialog from './components/OffConfigDialog';
import OllamaConfigDialog from './components/OllamaConfigDialog';

const DEFAULT_TARGETS: Targets = {
  min: { calories: 1600, saltG: 4.8, proteinG: 64, fatG: 56, carbsG: 200 },
  ideal: { calories: 2000, saltG: 6, proteinG: 80, fatG: 70, carbsG: 250 },
  max: { calories: 2400, saltG: 7.2, proteinG: 96, fatG: 84, carbsG: 300 },
};

export default function App() {
  const [tab, setTab] = useState<'day' | 'period' | 'ingredients'>('day');
  const [date, setDate] = useState(toDateString(new Date()));
  const [targets, setTargets] = useState<Targets>(DEFAULT_TARGETS);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [offOpen, setOffOpen] = useState(false);
  const [ollamaOpen, setOllamaOpen] = useState(false);

  useEffect(() => {
    targetsApi.get().then(setTargets);
  }, []);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AppBar position="sticky" color="primary">
        <Toolbar>
          <Typography variant="h6" sx={{ flexGrow: 1 }}>Kalorien</Typography>
          <IconButton color="inherit" aria-label="Einstellungen" onClick={(e) => setMenuAnchor(e.currentTarget)}>
            <SettingsIcon />
          </IconButton>
          <Menu anchorEl={menuAnchor} open={!!menuAnchor} onClose={() => setMenuAnchor(null)}>
            <MenuItem onClick={() => { setMenuAnchor(null); setTargetsOpen(true); }}>
              Soll-Mengen
            </MenuItem>
            <MenuItem onClick={() => { setMenuAnchor(null); setOffOpen(true); }}>
              Open Food Facts Zugang
            </MenuItem>
            <MenuItem onClick={() => { setMenuAnchor(null); setOllamaOpen(true); }}>
              Ollama URL
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      <Box sx={{ pb: 10, maxWidth: 720, mx: 'auto' }}>
        {tab === 'day' ? (
          <DayPage date={date} onDateChange={setDate} targets={targets} />
        ) : tab === 'period' ? (
          <PeriodPage />
        ) : (
          <IngredientsPage />
        )}
      </Box>

      <Paper sx={{ position: 'fixed', bottom: 0, left: 0, right: 0 }} elevation={3}>
        <BottomNavigation showLabels value={tab} onChange={(_, v) => setTab(v)}>
          <BottomNavigationAction label="Tag" value="day" icon={<TodayIcon />} />
          <BottomNavigationAction label="Zeitraum" value="period" icon={<DateRangeIcon />} />
          <BottomNavigationAction label="Zutaten" value="ingredients" icon={<KitchenIcon />} />
        </BottomNavigation>
      </Paper>

      <TargetsDialog
        open={targetsOpen}
        targets={targets}
        onClose={() => setTargetsOpen(false)}
        onSaved={setTargets}
      />
      <OffConfigDialog open={offOpen} onClose={() => setOffOpen(false)} />
      <OllamaConfigDialog open={ollamaOpen} onClose={() => setOllamaOpen(false)} />
    </ThemeProvider>
  );
}
