import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Check, Plus, X, Trash2, MapPin, Clock, List, Home as HomeIcon, ChevronRight, Search, Download, Upload, Settings as SettingsIcon } from 'lucide-react';
import { storage } from './storage';

const DEFAULT_ROOMS = ['Whole House', 'Kitchen', 'Bathroom', 'Bedroom', 'Garage', 'Exterior', 'HVAC'];

const UNIT_DAYS = { days: 1, weeks: 7, months: 30, years: 365 };

function addInterval(dateStr, value, unit) {
  const d = new Date(dateStr + 'T00:00:00');
  if (unit === 'days') d.setDate(d.getDate() + value);
  else if (unit === 'weeks') d.setDate(d.getDate() + value * 7);
  else if (unit === 'months') d.setMonth(d.getMonth() + value);
  else if (unit === 'years') d.setFullYear(d.getFullYear() + value);
  return d.toISOString().slice(0, 10);
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function daysBetween(a, b) {
  const d1 = new Date(a + 'T00:00:00');
  const d2 = new Date(b + 'T00:00:00');
  return Math.round((d2 - d1) / (1000 * 60 * 60 * 24));
}

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function monthLabel(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function frequencyLabel(value, unit) {
  const u = value === 1 ? unit.slice(0, -1) : unit;
  return `every ${value} ${u}`;
}

function dueStatusText(nextDue) {
  const diff = daysBetween(todayStr(), nextDue);
  if (diff < 0) return `${Math.abs(diff)} day${Math.abs(diff) === 1 ? '' : 's'} overdue`;
  if (diff === 0) return 'due today';
  return `due in ${diff} day${diff === 1 ? '' : 's'}`;
}

function statusOf(nextDue) {
  const diff = daysBetween(todayStr(), nextDue);
  if (diff < 0) return 'overdue';
  if (diff <= 7) return 'soon';
  return 'upcoming';
}

const STATUS_STYLES = {
  overdue: { text: 'text-orange-700', bg: 'bg-orange-50', label: 'OVERDUE' },
  soon: { text: 'text-teal-700', bg: 'bg-teal-50', label: 'DUE SOON' },
  upcoming: { text: 'text-stone-500', bg: 'bg-stone-50', label: 'UPCOMING' },
};

// Distinct from the orange/teal used for urgency text, so stripe color and status text
// never carry conflicting meanings at a glance.
const ROOM_PALETTE = [
  'bg-slate-500',
  'bg-purple-500',
  'bg-sky-500',
  'bg-rose-500',
  'bg-lime-600',
  'bg-indigo-500',
  'bg-fuchsia-500',
  'bg-cyan-600',
  'bg-violet-500',
  'bg-pink-500',
  'bg-emerald-600',
  'bg-blue-600',
  'bg-amber-500',
  'bg-red-500',
  'bg-green-600',
  'bg-stone-500',
];

// Picks the first palette color not already in use, so no two rooms collide
// until the palette is exhausted.
function nextAvailableColor(usedColors) {
  const free = ROOM_PALETTE.find((c) => !usedColors.includes(c));
  return free || ROOM_PALETTE[usedColors.length % ROOM_PALETTE.length];
}

function buildColorMap(roomNames, existing = {}) {
  const map = { ...existing };
  roomNames.forEach((name) => {
    if (!map[name]) map[name] = nextAvailableColor(Object.values(map));
  });
  return map;
}

export default function HouseholdTracker() {
  const [loading, setLoading] = useState(true);
  const [saveError, setSaveError] = useState(false);
  const [tasks, setTasks] = useState([]);
  const [rooms, setRooms] = useState(DEFAULT_ROOMS);
  const [roomColors, setRoomColors] = useState(() => buildColorMap(DEFAULT_ROOMS));
  const [view, setView] = useState('tasks');
  const [roomFilter, setRoomFilter] = useState('All');
  const [historyRoomFilter, setHistoryRoomFilter] = useState('All');
  const [historyQuery, setHistoryQuery] = useState('');
  const [editingTask, setEditingTask] = useState(null); // task object or 'new' marker via null+showModal
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [newRoomInput, setNewRoomInput] = useState('');
  const [flashId, setFlashId] = useState(null);
  const [importError, setImportError] = useState(null);
  const fileInputRef = useRef(null);

  // Load from storage
  useEffect(() => {
    (async () => {
      try {
        const result = await storage.get('household-data');
        if (result && result.value) {
          const parsed = JSON.parse(result.value);
          const loadedRooms =
            parsed.rooms && parsed.rooms.length ? parsed.rooms : DEFAULT_ROOMS;
          setTasks(parsed.tasks || []);
          setRooms(loadedRooms);
          // Data saved before colors existed has no map; backfill it here.
          setRoomColors(buildColorMap(loadedRooms, parsed.roomColors || {}));
        }
      } catch (e) {
        // no existing data yet, that's fine
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const persist = useCallback(async (nextTasks, nextRooms, nextColors) => {
    try {
      const result = await storage.set(
        'household-data',
        JSON.stringify({ tasks: nextTasks, rooms: nextRooms, roomColors: nextColors })
      );
      if (!result) setSaveError(true);
      else setSaveError(false);
    } catch (e) {
      setSaveError(true);
    }
  }, []);

  const updateTasks = (nextTasks) => {
    setTasks(nextTasks);
    persist(nextTasks, rooms, roomColors);
  };

  const updateRooms = (nextRooms, nextColors = roomColors) => {
    setRooms(nextRooms);
    setRoomColors(nextColors);
    persist(tasks, nextRooms, nextColors);
  };

  const colorFor = (room) => roomColors[room] || 'bg-stone-400';

  const setRoomColor = (room, color) => {
    updateRooms(rooms, { ...roomColors, [room]: color });
  };

  const markDone = (task) => {
    const today = todayStr();
    const nextDue = addInterval(today, task.frequencyValue, task.frequencyUnit);
    const updated = tasks.map((t) =>
      t.id === task.id
        ? { ...t, lastDone: today, nextDue, history: [{ date: today }, ...(t.history || [])] }
        : t
    );
    updateTasks(updated);
    setFlashId(task.id);
    setTimeout(() => setFlashId(null), 900);
  };

  const saveTask = (form) => {
    if (form.id) {
      const updated = tasks.map((t) => (t.id === form.id ? { ...t, ...form } : t));
      updateTasks(updated);
    } else {
      const startDue = form.startDue || todayStr();
      const newTask = {
        id: 'task_' + Date.now(),
        name: form.name,
        room: form.room,
        frequencyValue: form.frequencyValue,
        frequencyUnit: form.frequencyUnit,
        lastDone: null,
        nextDue: startDue,
        history: [],
      };
      updateTasks([...tasks, newTask]);
    }
    setShowTaskModal(false);
    setEditingTask(null);
  };

  const deleteTask = (id) => {
    updateTasks(tasks.filter((t) => t.id !== id));
    setShowTaskModal(false);
    setEditingTask(null);
  };

  const addRoom = (chosenColor) => {
    const name = newRoomInput.trim();
    if (!name || rooms.includes(name)) return;
    const color = chosenColor || nextAvailableColor(Object.values(roomColors));
    updateRooms([...rooms, name], { ...roomColors, [name]: color });
    setNewRoomInput('');
  };

  const deleteRoom = (room) => {
    if (tasks.some((t) => t.room === room)) return;
    const nextColors = { ...roomColors };
    delete nextColors[room];
    updateRooms(
      rooms.filter((r) => r !== room),
      nextColors
    );
  };

  const exportData = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      tasks,
      rooms,
      roomColors,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `household-backup-${todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const importData = (file) => {
    setImportError(null);
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        if (!parsed || !Array.isArray(parsed.tasks)) {
          setImportError('That file doesn’t look like a Household backup.');
          return;
        }
        const importedRooms =
          Array.isArray(parsed.rooms) && parsed.rooms.length ? parsed.rooms : DEFAULT_ROOMS;
        const importedColors = buildColorMap(importedRooms, parsed.roomColors || {});
        setTasks(parsed.tasks);
        setRooms(importedRooms);
        setRoomColors(importedColors);
        persist(parsed.tasks, importedRooms, importedColors);
      } catch (err) {
        setImportError('Couldn’t read that file — is it valid JSON?');
      }
    };
    reader.onerror = () => setImportError('Couldn’t read that file.');
    reader.readAsText(file);
  };

  const filteredTasks = tasks.filter((t) => roomFilter === 'All' || t.room === roomFilter);
  const grouped = { overdue: [], soon: [], upcoming: [] };
  filteredTasks.forEach((t) => grouped[statusOf(t.nextDue)].push(t));
  Object.values(grouped).forEach((arr) => arr.sort((a, b) => (a.nextDue < b.nextDue ? -1 : 1)));

  const allHistory = tasks
    .flatMap((t) => (t.history || []).map((h) => ({ ...h, taskName: t.name, room: t.room })))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  if (loading) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center">
        <p className="text-stone-400 font-mono text-sm">loading…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-50 flex flex-col font-sans">
      <style>{`
        input[type="date"] { -webkit-appearance: none; appearance: none; }
        input[type="date"]::-webkit-date-and-time-value { text-align: left; margin: 0; }
      `}</style>
      {/* Header */}
      <header
        className="bg-slate-800 text-stone-50 px-4 pb-4 sticky top-0 z-10"
        style={{ paddingTop: 'calc(1.5rem + env(safe-area-inset-top))' }}
      >
        <h1 className="text-xl font-bold tracking-tight">Household</h1>
        {saveError && (
          <p className="text-orange-300 text-xs mt-1 font-mono">couldn't save — check connection</p>
        )}
      </header>

      {/* Main content */}
      <main
        className="flex-1 overflow-y-auto"
        style={{ paddingBottom: 'calc(7rem + env(safe-area-inset-bottom))' }}
      >
        {view === 'tasks' && (
          <TasksView
            rooms={rooms}
            colorFor={colorFor}
            roomFilter={roomFilter}
            setRoomFilter={setRoomFilter}
            grouped={grouped}
            markDone={markDone}
            flashId={flashId}
            openTask={(t) => {
              setEditingTask(t);
              setShowTaskModal(true);
            }}
            hasAnyTasks={tasks.length > 0}
          />
        )}
        {view === 'rooms' && (
          <RoomsView
            rooms={rooms}
            colorFor={colorFor}
            setRoomColor={setRoomColor}
            roomColors={roomColors}
            tasks={tasks}
            newRoomInput={newRoomInput}
            setNewRoomInput={setNewRoomInput}
            addRoom={addRoom}
            deleteRoom={deleteRoom}
          />
        )}
        {view === 'settings' && (
          <SettingsView
            exportData={exportData}
            onPickImport={() => fileInputRef.current?.click()}
            importError={importError}
            hasData={tasks.length > 0}
            taskCount={tasks.length}
            roomCount={rooms.length}
          />
        )}
        {view === 'history' && (
          <HistoryView
            history={allHistory}
            rooms={rooms}
            colorFor={colorFor}
            roomFilter={historyRoomFilter}
            setRoomFilter={setHistoryRoomFilter}
            query={historyQuery}
            setQuery={setHistoryQuery}
          />
        )}
      </main>

      {/* Floating add button */}
      {view === 'tasks' && (
        <button
          onClick={() => {
            setEditingTask(null);
            setShowTaskModal(true);
          }}
          className="fixed right-4 bg-teal-600 text-white rounded-full w-14 h-14 flex items-center justify-center shadow-lg active:scale-95 transition-transform"
          style={{ bottom: 'calc(5rem + env(safe-area-inset-bottom))' }}
          aria-label="Add task"
        >
          <Plus size={26} />
        </button>
      )}

      {/* Bottom nav */}
      <nav
        className="fixed bottom-0 left-0 right-0 bg-white border-t border-stone-200 flex justify-around pt-2 z-10"
        style={{ paddingBottom: 'calc(0.5rem + env(safe-area-inset-bottom))' }}
      >
        <NavButton icon={<List size={20} />} label="Tasks" active={view === 'tasks'} onClick={() => setView('tasks')} />
        <NavButton icon={<HomeIcon size={20} />} label="Rooms" active={view === 'rooms'} onClick={() => setView('rooms')} />
        <NavButton icon={<Clock size={20} />} label="History" active={view === 'history'} onClick={() => setView('history')} />
        <NavButton icon={<SettingsIcon size={20} />} label="Settings" active={view === 'settings'} onClick={() => setView('settings')} />
      </nav>

      <input
        ref={fileInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) importData(file);
          e.target.value = '';
        }}
      />

      {showTaskModal && (
        <TaskModal
          task={editingTask}
          rooms={rooms}
          onSave={saveTask}
          onDelete={deleteTask}
          onClose={() => {
            setShowTaskModal(false);
            setEditingTask(null);
          }}
        />
      )}
    </div>
  );
}

function NavButton({ icon, label, active, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`flex flex-col items-center gap-0.5 px-4 py-1 ${active ? 'text-teal-700' : 'text-stone-400'}`}
    >
      {icon}
      <span className="text-[11px] font-medium">{label}</span>
    </button>
  );
}

function TasksView({ rooms, colorFor, roomFilter, setRoomFilter, grouped, markDone, flashId, openTask, hasAnyTasks }) {
  const sections = [
    ['overdue', grouped.overdue],
    ['soon', grouped.soon],
    ['upcoming', grouped.upcoming],
  ];
  const totalShown = grouped.overdue.length + grouped.soon.length + grouped.upcoming.length;

  return (
    <div>
      {/* Room filter chips */}
      <RoomChips rooms={rooms} colorFor={colorFor} value={roomFilter} onChange={setRoomFilter} />

      {!hasAnyTasks && (
        <div className="px-4 py-16 text-center">
          <p className="text-stone-500 mb-1">No tasks yet.</p>
          <p className="text-stone-400 text-sm">Tap + to add the first thing to track.</p>
        </div>
      )}

      {hasAnyTasks && totalShown === 0 && (
        <div className="px-4 py-16 text-center">
          <p className="text-stone-500">Nothing tracked in this room yet.</p>
        </div>
      )}

      {sections.map(([key, list]) =>
        list.length > 0 ? (
          <div key={key} className="mb-2">
            <p className={`px-4 pt-2 pb-1 text-xs font-bold tracking-wider ${STATUS_STYLES[key].text}`}>
              {STATUS_STYLES[key].label}
            </p>
            <div className="px-4 flex flex-col gap-2">
              {list.map((t) => (
                <TaskCard key={t.id} task={t} colorFor={colorFor} markDone={markDone} flashing={flashId === t.id} onOpen={() => openTask(t)} />
              ))}
            </div>
          </div>
        ) : null
      )}
    </div>
  );
}

function TaskCard({ task, colorFor, markDone, flashing, onOpen }) {
  const status = statusOf(task.nextDue);
  const styles = STATUS_STYLES[status];
  return (
    <div className={`flex items-stretch bg-white rounded-lg shadow-sm overflow-hidden transition-colors ${flashing ? 'bg-teal-50' : ''}`}>
      <div className={`w-1.5 ${colorFor(task.room)}`} />
      <button className="flex-1 text-left px-3 py-3" onClick={onOpen}>
        <p className="font-semibold text-slate-800">{task.name}</p>
        <div className="flex items-center gap-1 mt-1 text-stone-500 text-xs">
          <MapPin size={12} />
          <span>{task.room}</span>
          <span className="mx-1">·</span>
          <span>{frequencyLabel(task.frequencyValue, task.frequencyUnit)}</span>
        </div>
        <p className={`text-xs font-mono mt-1 ${styles.text}`}>{dueStatusText(task.nextDue)}</p>
      </button>
      <button
        onClick={() => markDone(task)}
        className="px-4 flex items-center justify-center text-stone-300 active:text-teal-600"
        aria-label="Mark done"
      >
        <Check size={22} strokeWidth={3} className={flashing ? 'text-teal-600' : ''} />
      </button>
    </div>
  );
}

function ColorSwatches({ selected, taken = [], onPick }) {
  return (
    <div className="flex flex-wrap gap-2">
      {ROOM_PALETTE.map((c) => {
        const isSelected = c === selected;
        const isTaken = taken.includes(c) && !isSelected;
        return (
          <button
            key={c}
            onClick={() => onPick(c)}
            aria-label={isTaken ? 'Color already used' : 'Choose color'}
            className={`w-7 h-7 rounded-full ${c} flex items-center justify-center transition-transform ${
              isSelected ? 'ring-2 ring-offset-2 ring-slate-800 scale-110' : ''
            } ${isTaken ? 'opacity-30' : ''}`}
          >
            {isSelected && <Check size={14} strokeWidth={3} className="text-white" />}
          </button>
        );
      })}
    </div>
  );
}

function RoomsView({
  rooms,
  colorFor,
  setRoomColor,
  roomColors,
  tasks,
  newRoomInput,
  setNewRoomInput,
  addRoom,
  deleteRoom,
}) {
  const [pendingColor, setPendingColor] = useState(null);
  const [editingColorFor, setEditingColorFor] = useState(null);

  const usedColors = Object.values(roomColors);
  const suggested = pendingColor || nextAvailableColor(usedColors);
  const nameTaken = rooms.includes(newRoomInput.trim());
  const canAdd = newRoomInput.trim().length > 0 && !nameTaken;

  const submitNewRoom = () => {
    if (!canAdd) return;
    addRoom(suggested);
    setPendingColor(null);
  };

  return (
    <div className="px-4 py-3">
      {/* Add room */}
      <div className="bg-white rounded-lg p-3 shadow-sm mb-5">
        <div className="flex gap-2 mb-3">
          <input
            value={newRoomInput}
            onChange={(e) => setNewRoomInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submitNewRoom()}
            placeholder="Add a room or area"
            className="flex-1 min-w-0 box-border border border-stone-300 rounded-lg px-3 py-2 text-base bg-white"
            style={{ WebkitAppearance: 'none', appearance: 'none' }}
          />
          <button
            onClick={submitNewRoom}
            disabled={!canAdd}
            className={`rounded-lg px-4 text-sm font-medium text-white ${
              canAdd ? 'bg-teal-600' : 'bg-stone-300'
            }`}
          >
            Add
          </button>
        </div>
        {nameTaken && (
          <p className="text-xs text-orange-700 mb-2">That room already exists.</p>
        )}
        <p className="text-xs font-semibold text-stone-500 mb-2">COLOR</p>
        <ColorSwatches selected={suggested} taken={usedColors} onPick={setPendingColor} />
        <p className="text-xs text-stone-400 mt-2">
          Faded colors are already used by another room.
        </p>
      </div>

      {/* Room list */}
      <div className="flex flex-col gap-2">
        {rooms.map((r) => {
          const count = tasks.filter((t) => t.room === r).length;
          const isEditing = editingColorFor === r;
          return (
            <div key={r} className="bg-white rounded-lg shadow-sm overflow-hidden">
              <div className="flex items-center justify-between px-3 py-3">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setEditingColorFor(isEditing ? null : r)}
                    className={`w-5 h-5 rounded-full ${colorFor(r)} ${
                      isEditing ? 'ring-2 ring-offset-2 ring-slate-800' : ''
                    }`}
                    aria-label={`Change color for ${r}`}
                  />
                  <div>
                    <p className="font-medium text-slate-800">{r}</p>
                    <p className="text-xs text-stone-400">
                      {count} task{count === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => deleteRoom(r)}
                  disabled={count > 0}
                  className={count > 0 ? 'text-stone-200' : 'text-stone-400 active:text-orange-600'}
                  title={count > 0 ? 'Reassign tasks before deleting' : 'Delete room'}
                >
                  <Trash2 size={18} />
                </button>
              </div>
              {isEditing && (
                <div className="px-3 pb-3 pt-1 border-t border-stone-100">
                  <ColorSwatches
                    selected={colorFor(r)}
                    taken={usedColors}
                    onPick={(c) => {
                      setRoomColor(r, c);
                      setEditingColorFor(null);
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SettingsView({ exportData, onPickImport, importError, hasData, taskCount, roomCount }) {
  const [confirmImport, setConfirmImport] = useState(false);

  return (
    <div className="px-4 py-3">
      <div className="bg-white rounded-lg p-4 shadow-sm">
        <p className="text-xs font-semibold text-stone-500 mb-1">BACKUP &amp; RESTORE</p>
        <p className="text-xs text-stone-400 mb-4">
          Export saves all your tasks, history, and rooms to a file you can keep somewhere safe.
          Import restores everything from a saved backup, replacing what's currently in the app.
        </p>
        <div className="flex gap-2">
          <button
            onClick={exportData}
            disabled={!hasData}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium border ${
              hasData
                ? 'border-stone-300 text-slate-800 active:bg-stone-100'
                : 'border-stone-200 text-stone-300'
            }`}
          >
            <Download size={16} /> Export
          </button>
          <button
            onClick={() => setConfirmImport(true)}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-sm font-medium border border-stone-300 text-slate-800 active:bg-stone-100"
          >
            <Upload size={16} /> Import
          </button>
        </div>
        {importError && <p className="text-xs text-orange-700 mt-2">{importError}</p>}
        <p className="text-xs text-stone-400 mt-4 pt-3 border-t border-stone-100">
          {taskCount} task{taskCount === 1 ? '' : 's'} · {roomCount} room{roomCount === 1 ? '' : 's'} currently tracked
        </p>
      </div>

      {confirmImport && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-30 px-6" onClick={() => setConfirmImport(false)}>
          <div className="bg-white rounded-2xl p-5 w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-800 mb-1">Import backup?</h3>
            <p className="text-sm text-stone-500 mb-4">
              This replaces all current tasks, history, and rooms with the contents of the backup
              file. Consider exporting first if you might want to keep what you have now.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmImport(false)}
                className="flex-1 py-2.5 rounded-lg text-sm font-medium border border-stone-300 text-slate-600"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  setConfirmImport(false);
                  onPickImport();
                }}
                className="flex-1 py-2.5 rounded-lg text-sm font-semibold text-white bg-teal-600"
              >
                Choose file
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RoomChips({ rooms, colorFor, value, onChange }) {
  return (
    <div className="flex gap-2 overflow-x-auto px-4 py-3 no-scrollbar">
      {['All', ...rooms].map((r) => (
        <button
          key={r}
          onClick={() => onChange(r)}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm whitespace-nowrap border ${
            value === r
              ? 'bg-slate-800 text-white border-slate-800'
              : 'bg-white text-stone-600 border-stone-300'
          }`}
        >
          {r !== 'All' && <span className={`w-2 h-2 rounded-full ${colorFor(r)}`} />}
          {r}
        </button>
      ))}
    </div>
  );
}

function HistoryView({ history, rooms, colorFor, roomFilter, setRoomFilter, query, setQuery }) {
  const q = query.trim().toLowerCase();
  const filtered = history.filter((h) => {
    const roomMatch = roomFilter === 'All' || h.room === roomFilter;
    const textMatch =
      !q || h.taskName.toLowerCase().includes(q) || h.room.toLowerCase().includes(q);
    return roomMatch && textMatch;
  });

  // Group into months, preserving the reverse-chronological order already applied.
  const months = [];
  filtered.forEach((h) => {
    const label = monthLabel(h.date);
    const last = months[months.length - 1];
    if (last && last.label === label) last.entries.push(h);
    else months.push({ label, entries: [h] });
  });

  return (
    <div>
      <div className="px-4 pt-3">
        <div className="relative">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 pointer-events-none"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tasks or rooms"
            className="w-full box-border border border-stone-300 rounded-lg pl-9 pr-9 py-2 text-base bg-white"
            style={{ WebkitAppearance: 'none', appearance: 'none', minWidth: 0 }}
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 p-1"
              aria-label="Clear search"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <RoomChips rooms={rooms} colorFor={colorFor} value={roomFilter} onChange={setRoomFilter} />

      {history.length === 0 && (
        <div className="px-4 py-16 text-center">
          <p className="text-stone-500">Nothing logged yet.</p>
          <p className="text-stone-400 text-sm">Mark a task done and it'll show up here.</p>
        </div>
      )}

      {history.length > 0 && filtered.length === 0 && (
        <div className="px-4 py-16 text-center">
          <p className="text-stone-500">No matches.</p>
          <p className="text-stone-400 text-sm">Try a different word, or clear the filters.</p>
        </div>
      )}

      {filtered.length > 0 && (q || roomFilter !== 'All') && (
        <p className="px-4 pt-3 pb-1 text-xs font-mono text-stone-400">
          {filtered.length} match{filtered.length === 1 ? '' : 'es'}
        </p>
      )}

      {months.map((m) => (
        <div key={m.label} className="mb-2">
          <div className="flex items-baseline justify-between px-4 pt-2 pb-1">
            <p className="text-xs font-bold tracking-wider text-stone-500">{m.label.toUpperCase()}</p>
            <p className="text-xs font-mono text-stone-400">
              {m.entries.length} logged
            </p>
          </div>
          <div className="px-4 flex flex-col gap-2">
            {m.entries.map((h, i) => (
              <div
                key={h.date + h.taskName + i}
                className="flex items-stretch bg-white rounded-lg shadow-sm overflow-hidden"
              >
                <div className={`w-1.5 ${colorFor(h.room)}`} />
                <div className="flex-1 flex items-center justify-between px-3 py-3">
                  <div>
                    <p className="font-medium text-slate-800">{h.taskName}</p>
                    <p className="text-xs text-stone-400 flex items-center gap-1 mt-0.5">
                      <MapPin size={11} /> {h.room}
                    </p>
                  </div>
                  <p className="text-xs font-mono text-stone-500 pl-2">{formatDate(h.date)}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TaskModal({ task, rooms, onSave, onDelete, onClose }) {
  const [name, setName] = useState(task?.name || '');
  const [room, setRoom] = useState(task?.room || rooms[0]);
  // Kept as a string so the field can be empty mid-edit; coerced to a number on save.
  const [frequencyValue, setFrequencyValue] = useState(String(task?.frequencyValue || 3));
  const [frequencyUnit, setFrequencyUnit] = useState(task?.frequencyUnit || 'months');
  const [startDue, setStartDue] = useState(task?.nextDue || todayStr());

  const parsedFrequency = parseInt(frequencyValue, 10);
  const canSave = name.trim().length > 0 && Number.isFinite(parsedFrequency) && parsedFrequency > 0;

  return (
    <div className="fixed inset-0 bg-black/40 flex items-end z-20" onClick={onClose}>
      <div
        className="bg-white w-full min-w-0 rounded-t-2xl px-4 pt-4 pb-6 max-h-[85vh] overflow-y-auto overflow-x-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold text-slate-800">{task ? 'Edit Task' : 'New Task'}</h2>
          <button onClick={onClose} className="text-stone-400">
            <X size={22} />
          </button>
        </div>

        <label className="block text-xs font-semibold text-stone-500 mb-1">TASK NAME</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Replace HVAC filter"
          className="w-full border border-stone-300 rounded-lg px-3 py-2 mb-4 text-base"
        />

        <label className="block text-xs font-semibold text-stone-500 mb-1">ROOM / AREA</label>
        <select
          value={room}
          onChange={(e) => setRoom(e.target.value)}
          className="w-full border border-stone-300 rounded-lg px-3 py-2 mb-4 text-base bg-white"
        >
          {rooms.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>

        <label className="block text-xs font-semibold text-stone-500 mb-1">REPEATS</label>
        <div className="flex gap-2 mb-4">
          <input
            type="text"
            inputMode="numeric"
            value={frequencyValue}
            onChange={(e) => setFrequencyValue(e.target.value.replace(/[^0-9]/g, ''))}
            onFocus={(e) => e.target.select()}
            className="w-20 border border-stone-300 rounded-lg px-3 py-2 text-base font-mono"
          />
          <select
            value={frequencyUnit}
            onChange={(e) => setFrequencyUnit(e.target.value)}
            className="flex-1 border border-stone-300 rounded-lg px-3 py-2 text-base bg-white"
          >
            <option value="days">days</option>
            <option value="weeks">weeks</option>
            <option value="months">months</option>
            <option value="years">years</option>
          </select>
        </div>

        {!task && (
          <>
            <label className="block text-xs font-semibold text-stone-500 mb-1">FIRST DUE DATE</label>
            <input
              type="date"
              value={startDue}
              onChange={(e) => setStartDue(e.target.value)}
              className="w-full box-border border border-stone-300 rounded-lg px-3 py-2 mb-4 text-base bg-white"
              style={{
                WebkitAppearance: 'none',
                appearance: 'none',
                display: 'block',
                width: '100%',
                maxWidth: '100%',
                minWidth: 0,
                minHeight: '2.75rem',
              }}
            />
          </>
        )}

        {task && task.history && task.history.length > 0 && (
          <div className="mb-4">
            <p className="text-xs font-semibold text-stone-500 mb-1">RECENT HISTORY</p>
            <div className="flex flex-col gap-1">
              {task.history.slice(0, 5).map((h, i) => (
                <p key={i} className="text-sm text-stone-600 font-mono">
                  {formatDate(h.date)}
                </p>
              ))}
            </div>
          </div>
        )}

        <div className="flex gap-2 mt-2">
          {task && (
            <button
              onClick={() => onDelete(task.id)}
              className="px-4 py-2.5 rounded-lg border border-orange-300 text-orange-700 text-sm font-medium flex items-center gap-1"
            >
              <Trash2 size={16} /> Delete
            </button>
          )}
          <button
            disabled={!canSave}
            onClick={() =>
              onSave({
                id: task?.id,
                name: name.trim(),
                room,
                frequencyValue: parsedFrequency,
                frequencyUnit,
                startDue,
              })
            }
            className={`flex-1 py-2.5 rounded-lg text-sm font-semibold text-white ${
              canSave ? 'bg-teal-600' : 'bg-stone-300'
            }`}
          >
            {task ? 'Save Changes' : 'Add Task'}
          </button>
        </div>
      </div>
    </div>
  );
}
