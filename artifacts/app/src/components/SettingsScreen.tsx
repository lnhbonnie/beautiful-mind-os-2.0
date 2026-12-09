import React, { useState, useRef, useCallback } from 'react';
import { useSettings, minutesToTimeString, timeStringToMinutes } from '../lib/settings';

type Section = 'profile' | 'general' | 'rituals';

type PublicProfile = {
  firstName: string | null;
  lastName: string | null;
  preferredName: string | null;
  displayNameSource: 'first_name' | 'preferred_name';
  createdAt: string;
  updatedAt: string;
};

type ProfileUpdateData = Partial<Pick<PublicProfile, 'firstName' | 'lastName' | 'preferredName' | 'displayNameSource'>>;

interface Props {
  onBack: () => void;
  profile: PublicProfile | null;
  onProfileUpdate: (data: ProfileUpdateData) => Promise<void>;
}

// ─── Curated IANA timezone list ───────────────────────────────────────────────
const TIMEZONE_OPTIONS: { iana: string; label: string }[] = [
  { iana: 'Pacific/Honolulu',      label: '(UTC-10:00) Hawaii' },
  { iana: 'America/Anchorage',     label: '(UTC-09:00) Alaska' },
  { iana: 'America/Los_Angeles',   label: '(UTC-08:00) Pacific Time (US & Canada)' },
  { iana: 'America/Denver',        label: '(UTC-07:00) Mountain Time (US & Canada)' },
  { iana: 'America/Phoenix',       label: '(UTC-07:00) Arizona (no DST)' },
  { iana: 'America/Chicago',       label: '(UTC-06:00) Central Time (US & Canada)' },
  { iana: 'America/Mexico_City',   label: '(UTC-06:00) Mexico City' },
  { iana: 'America/New_York',      label: '(UTC-05:00) Eastern Time (US & Canada)' },
  { iana: 'America/Toronto',       label: '(UTC-05:00) Toronto' },
  { iana: 'America/Halifax',       label: '(UTC-04:00) Atlantic Time (Canada)' },
  { iana: 'America/Sao_Paulo',     label: '(UTC-03:00) Brasilia' },
  { iana: 'America/Argentina/Buenos_Aires', label: '(UTC-03:00) Buenos Aires' },
  { iana: 'Atlantic/Azores',       label: '(UTC-01:00) Azores' },
  { iana: 'Europe/London',         label: '(UTC+00:00) London, Dublin, Lisbon' },
  { iana: 'Africa/Casablanca',     label: '(UTC+00:00) Casablanca' },
  { iana: 'Europe/Paris',          label: '(UTC+01:00) Paris, Amsterdam, Berlin' },
  { iana: 'Europe/Rome',           label: '(UTC+01:00) Rome, Madrid, Zurich' },
  { iana: 'Europe/Stockholm',      label: '(UTC+01:00) Stockholm, Copenhagen' },
  { iana: 'Africa/Lagos',          label: '(UTC+01:00) West Central Africa' },
  { iana: 'Europe/Athens',         label: '(UTC+02:00) Athens, Bucharest' },
  { iana: 'Africa/Johannesburg',   label: '(UTC+02:00) Johannesburg, Cairo' },
  { iana: 'Europe/Istanbul',       label: '(UTC+03:00) Istanbul' },
  { iana: 'Asia/Riyadh',           label: '(UTC+03:00) Riyadh, Kuwait' },
  { iana: 'Europe/Moscow',         label: '(UTC+03:00) Moscow, St. Petersburg' },
  { iana: 'Asia/Dubai',            label: '(UTC+04:00) Abu Dhabi, Dubai' },
  { iana: 'Asia/Karachi',          label: '(UTC+05:00) Karachi, Islamabad' },
  { iana: 'Asia/Kolkata',          label: '(UTC+05:30) Mumbai, New Delhi' },
  { iana: 'Asia/Dhaka',            label: '(UTC+06:00) Dhaka' },
  { iana: 'Asia/Bangkok',          label: '(UTC+07:00) Bangkok, Hanoi, Jakarta' },
  { iana: 'Asia/Shanghai',         label: '(UTC+08:00) Beijing, Shanghai, Hong Kong' },
  { iana: 'Asia/Singapore',        label: '(UTC+08:00) Singapore, Kuala Lumpur' },
  { iana: 'Asia/Taipei',           label: '(UTC+08:00) Taipei' },
  { iana: 'Asia/Tokyo',            label: '(UTC+09:00) Tokyo, Osaka, Seoul' },
  { iana: 'Australia/Adelaide',    label: '(UTC+09:30) Adelaide' },
  { iana: 'Australia/Sydney',      label: '(UTC+10:00) Sydney, Melbourne' },
  { iana: 'Pacific/Auckland',      label: '(UTC+12:00) Auckland, Wellington' },
];

export function SettingsScreen({ onBack, profile, onProfileUpdate }: Props) {
  const [activeSection, setActiveSection] = useState<Section>('rituals');
  const [settings, updateSettings] = useSettings();

  const SECTIONS: { key: Section; label: string }[] = [
    { key: 'profile', label: 'Profile' },
    { key: 'general', label: 'General' },
    { key: 'rituals', label: 'Rituals' },
  ];

  return (
    <div style={{
      height: '100vh',
      display: 'flex',
      flexDirection: 'column',
      background: '#FAF7F2',
      fontFamily: 'Inter, sans-serif',
      color: '#111827',
    }}>
      {/* Top bar */}
      <div style={{
        height: 52,
        display: 'flex',
        alignItems: 'center',
        padding: '0 24px',
        borderBottom: '1px solid #E8DDD0',
        flexShrink: 0,
      }}>
        <button
          onClick={onBack}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            fontSize: 13,
            color: '#6B7280',
            padding: '4px 8px',
            borderRadius: 6,
            fontFamily: 'inherit',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = '#F0EBE3')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'none')}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <path d="M19 12H5M12 5l-7 7 7 7" />
          </svg>
          Return to workspace
        </button>
      </div>

      {/* Body */}
      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {/* Left sidebar */}
        <div style={{
          width: 200,
          flexShrink: 0,
          borderRight: '1px solid #E8DDD0',
          paddingTop: 24,
          paddingLeft: 16,
          paddingRight: 16,
        }}>
          <div style={{
            fontSize: 10,
            fontWeight: 600,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: '#9CA3AF',
            marginBottom: 8,
            paddingLeft: 8,
          }}>Account</div>

          {SECTIONS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setActiveSection(key)}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                padding: '7px 10px',
                borderRadius: 7,
                border: 'none',
                cursor: 'pointer',
                fontSize: 13,
                fontFamily: 'inherit',
                fontWeight: activeSection === key ? 500 : 400,
                color: activeSection === key ? '#111827' : '#6B7280',
                background: activeSection === key ? '#EDE8E0' : 'none',
                marginBottom: 2,
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Right content */}
        <div style={{
          flex: 1,
          minWidth: 0,
          overflowY: 'auto',
          padding: '32px 40px',
          maxWidth: 680,
        }}>
          {activeSection === 'profile' && (
            <ProfileSection
              profile={profile}
              onProfileUpdate={onProfileUpdate}
            />
          )}

          {activeSection === 'general' && (
            <div>
              <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 4, marginTop: 0 }}>General</h2>
              <p style={{ fontSize: 13, color: '#6B7280', marginBottom: 32, marginTop: 0 }}>
                Configure time, timezone, and display preferences.
              </p>

              {/* Set time and time zone automatically */}
              <SettingRow
                icon={<ClockGlobeIcon />}
                label="Set time and time zone automatically"
                description="Use your device's current timezone and clock. Turn off to set manually."
              >
                <Toggle
                  on={settings.automaticTimeAndTimeZone}
                  onChange={(v) => updateSettings({ automaticTimeAndTimeZone: v })}
                />
              </SettingRow>

              {!settings.automaticTimeAndTimeZone && (
                <>
                  <Divider />

                  {/* Manual timezone dropdown */}
                  <SettingRow
                    label="Time zone"
                    description="Select the timezone used for your schedule and clock."
                  >
                    <select
                      value={settings.timezone}
                      onChange={(e) => updateSettings({ timezone: e.target.value })}
                      style={{
                        border: '1px solid #D1C9BE',
                        borderRadius: 7,
                        padding: '6px 28px 6px 10px',
                        fontSize: 13,
                        fontFamily: 'inherit',
                        background: '#FFF',
                        color: '#111827',
                        cursor: 'pointer',
                        outline: 'none',
                        appearance: 'none',
                        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%236B7280' stroke-width='1.5' stroke-linecap='round' fill='none'/%3E%3C/svg%3E")`,
                        backgroundRepeat: 'no-repeat',
                        backgroundPosition: 'right 10px center',
                        minWidth: 260,
                      }}
                    >
                      {TIMEZONE_OPTIONS.map((tz) => (
                        <option key={tz.iana} value={tz.iana}>{tz.label}</option>
                      ))}
                    </select>
                  </SettingRow>

                  <Divider />

                  {/* Adjust for DST */}
                  <SettingRow
                    label="Adjust for daylight saving time automatically"
                    description="When using an IANA timezone, daylight saving adjustments are applied automatically."
                  >
                    <Toggle
                      on={settings.adjustDaylightSavingAutomatically}
                      onChange={(v) => updateSettings({ adjustDaylightSavingAutomatically: v })}
                    />
                  </SettingRow>
                </>
              )}
            </div>
          )}

          {activeSection === 'rituals' && (
            <div>
              <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 4, marginTop: 0 }}>Rituals</h2>
              <p style={{ fontSize: 13, color: '#6B7280', marginBottom: 32, marginTop: 0 }}>
                Set your workday boundaries and daily planning preferences.
              </p>

              {/* Workday start */}
              <SettingRow
                label="When do you want your workday to start?"
                description="We use this as the default start of your Today's Flow. If you schedule something earlier, the timeline expands to include it."
              >
                <TimeInput
                  value={minutesToTimeString(settings.workdayStartMinutes)}
                  onChange={(v) => updateSettings({ workdayStartMinutes: timeStringToMinutes(v) })}
                />
              </SettingRow>

              <Divider />

              {/* Workday end */}
              <SettingRow
                label="When do you want your workday to end?"
                description="We use this as the default end of your Today's Flow. If you schedule something later, the timeline expands to include it."
              >
                <TimeInput
                  value={minutesToTimeString(settings.workdayEndMinutes)}
                  onChange={(v) => updateSettings({ workdayEndMinutes: timeStringToMinutes(v) })}
                />
              </SettingRow>

              <Divider />

              {/* Adaptive daily planning */}
              <SettingRow
                label="Adaptive daily planning"
                description="Today's Flow updates as your tasks and schedule change throughout the day."
              >
                <Toggle
                  on={settings.automatedDailyPlanningEnabled}
                  onChange={(v) => updateSettings({ automatedDailyPlanningEnabled: v })}
                />
              </SettingRow>

              <Divider />

              {/* Roll over unfinished tasks (child of Adaptive daily planning) */}
              <div style={{
                opacity: settings.automatedDailyPlanningEnabled ? 1 : 0.38,
                pointerEvents: settings.automatedDailyPlanningEnabled ? 'auto' : 'none',
                transition: 'opacity 0.15s',
              }}>
                <SettingRow
                  label="Roll over unfinished tasks"
                  description="Unfinished tasks from prior days appear as proposed items. Add places the task in Today's Flow; No keeps the task in its original group."
                >
                  <Toggle
                    on={settings.autoRolloverTasksEnabled}
                    onChange={(v) => updateSettings({ autoRolloverTasksEnabled: v })}
                    disabled={!settings.automatedDailyPlanningEnabled}
                  />
                </SettingRow>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Profile section ──────────────────────────────────────────────────────────

function ProfileSection({
  profile,
  onProfileUpdate,
}: {
  profile: PublicProfile | null;
  onProfileUpdate: (data: ProfileUpdateData) => Promise<void>;
}) {
  // Local input state — initialised from profile, reflects edits before save
  const [firstName, setFirstName] = useState(profile?.firstName ?? '');
  const [lastName, setLastName] = useState(profile?.lastName ?? '');
  const [preferredName, setPreferredName] = useState(profile?.preferredName ?? '');
  const [displayNameSource, setDisplayNameSource] = useState<'first_name' | 'preferred_name'>(
    profile?.displayNameSource ?? 'first_name',
  );

  // Monotonic save version — prevents stale responses from clobbering newer edits
  const saveVersionRef = useRef(0);

  const autosave = useCallback(
    async (data: ProfileUpdateData) => {
      const myVersion = ++saveVersionRef.current;
      try {
        await onProfileUpdate(data);
        // onProfileUpdate updates the React Query cache in the parent.
        // Only apply if no newer save has been issued since we fired.
        if (myVersion !== saveVersionRef.current) return;
        // Parent already updated the cache; nothing more to do here.
      } catch (err) {
        console.error('Profile autosave failed:', err);
      }
    },
    [onProfileUpdate],
  );

  // Blur → autosave for text fields
  const handleFirstNameBlur = () =>
    autosave({ firstName: firstName.trim() || null });
  const handleLastNameBlur = () =>
    autosave({ lastName: lastName.trim() || null });
  const handlePreferredNameBlur = () =>
    autosave({ preferredName: preferredName.trim() || null });

  // Immediate → autosave for radio
  const handleSourceChange = (value: 'first_name' | 'preferred_name') => {
    setDisplayNameSource(value);
    autosave({ displayNameSource: value });
  };

  const nameInputStyle: React.CSSProperties = {
    border: '1px solid #D1C9BE',
    borderRadius: 7,
    padding: '7px 10px',
    fontSize: 13,
    fontFamily: 'inherit',
    background: '#FFF',
    color: '#111827',
    outline: 'none',
    width: 220,
  };

  return (
    <div>
      <h2 style={{ fontSize: 18, fontWeight: 600, marginBottom: 4, marginTop: 0 }}>Profile</h2>
      <p style={{ fontSize: 13, color: '#6B7280', marginBottom: 32, marginTop: 0 }}>
        How you want the app to know you.
      </p>

      {/* First name */}
      <SettingRow label="First name">
        <input
          type="text"
          value={firstName}
          onChange={(e) => setFirstName(e.target.value)}
          onBlur={handleFirstNameBlur}
          style={nameInputStyle}
        />
      </SettingRow>

      <Divider />

      {/* Last name */}
      <SettingRow label="Last name">
        <input
          type="text"
          value={lastName}
          onChange={(e) => setLastName(e.target.value)}
          onBlur={handleLastNameBlur}
          style={nameInputStyle}
        />
      </SettingRow>

      <Divider />

      {/* Preferred name */}
      <SettingRow
        label="Preferred name"
        description="Optional. A nickname or name you go by other than your first name."
      >
        <input
          type="text"
          value={preferredName}
          onChange={(e) => setPreferredName(e.target.value)}
          onBlur={handlePreferredNameBlur}
          style={nameInputStyle}
        />
      </SettingRow>

      <Divider />

      {/* Call me by */}
      <SettingRow
        label="Call me by"
        description="Which name appears in the app's greeting."
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(['first_name', 'preferred_name'] as const).map((val) => (
            <label
              key={val}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
                fontSize: 13,
                color: '#374151',
              }}
            >
              <input
                type="radio"
                name="displayNameSource"
                value={val}
                checked={displayNameSource === val}
                onChange={() => handleSourceChange(val)}
                style={{ accentColor: '#111827', width: 15, height: 15, cursor: 'pointer' }}
              />
              {val === 'first_name' ? 'First name' : 'Preferred name'}
            </label>
          ))}
        </div>
      </SettingRow>
    </div>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function ClockGlobeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
      <path d="M2 12h2M20 12h2M12 2v2M12 20v2" />
    </svg>
  );
}

function SettingRow({ label, description, children, icon }: {
  label: string;
  description?: string;
  children: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 24,
      padding: '16px 0',
    }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        {icon && <div style={{ paddingTop: 1 }}>{icon}</div>}
        <div>
          <div style={{ fontSize: 14, fontWeight: 500, color: '#111827', marginBottom: 3 }}>{label}</div>
          {description && (
            <div style={{ fontSize: 12, color: '#9CA3AF', lineHeight: 1.5 }}>{description}</div>
          )}
        </div>
      </div>
      <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center' }}>
        {children}
      </div>
    </div>
  );
}

function Divider() {
  return <div style={{ height: 1, background: '#E8DDD0' }} />;
}

function TimeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="time"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{
        border: '1px solid #D1C9BE',
        borderRadius: 7,
        padding: '6px 10px',
        fontSize: 13,
        fontFamily: 'inherit',
        background: '#FFF',
        color: '#111827',
        cursor: 'pointer',
        outline: 'none',
      }}
    />
  );
}

function Toggle({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={() => onChange(!on)}
      style={{
        width: 42,
        height: 24,
        borderRadius: 12,
        border: 'none',
        cursor: disabled ? 'not-allowed' : 'pointer',
        background: on && !disabled ? '#111827' : '#D1C9BE',
        position: 'relative',
        flexShrink: 0,
        transition: 'background 0.2s',
        opacity: disabled ? 0.45 : 1,
        padding: 0,
      }}
    >
      <span style={{
        position: 'absolute',
        top: 3,
        left: on ? 21 : 3,
        width: 18,
        height: 18,
        borderRadius: '50%',
        background: '#FFF',
        transition: 'left 0.18s',
        display: 'block',
      }} />
    </button>
  );
}
