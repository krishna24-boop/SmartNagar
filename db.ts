import initSqlJs, { type Database } from 'sql.js';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  areNearby,
  calculatePriority,
  descriptionsAreSimilar,
  hasPublicSafetyImpact,
} from './src/lib/priorityEngine';
import type { DepartmentType, PriorityLevel } from './src/types';

type UserRecord = {
  id: string;
  emailOrMobile: string;
  role: string;
  department?: string;
};

type AnalyticsComplaint = ComplaintRecord & {
  description: string;
  slaHours?: number;
  aiAnalysis?: { detectedSeverity?: unknown; severity?: unknown };
  weather?: { risk?: 'normal' | 'light_rain' | 'heavy_rain' | 'flood' };
};

type ComplaintRecord = {
  id: string;
  trackingId: string;
  citizenId: string;
  category: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  priority: { totalScore: number };
  location: {
    lat: number;
    lng: number;
    address: string;
    landmark?: string;
    ward?: string;
  };
};

export interface ComplaintFilters {
  citizenId?: string;
  category?: string;
  openOnly?: boolean;
  near?: { lat: number; lng: number; radiusMeters: number };
}

export interface ComplaintEvent {
  actorId: string;
  status: string;
  note?: string;
  resolutionPhotoUrl?: string;
  resolutionNote?: string;
  departmentEta?: string;
  assignedTo?: string;
  createdAt: string;
}

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
let database: Database | null = null;
let activeDatabasePath = '';

function getDatabase(): Database {
  if (!database) {
    throw new Error('SQLite database has not been initialized.');
  }
  return database;
}

function resolveDatabasePath(databasePath?: string): string {
  const configuredPath = databasePath || process.env.SQLITE_DB_PATH || 'data/nagarvani.sqlite';
  return path.isAbsolute(configuredPath)
    ? configuredPath
    : path.resolve(serverDirectory, configuredPath);
}

function persistDatabase(): void {
  const db = getDatabase();
  const temporaryPath = `${activeDatabasePath}.${process.pid}.tmp`;
  writeFileSync(temporaryPath, Buffer.from(db.export()));
  renameSync(temporaryPath, activeDatabasePath);
}

function runTransaction(action: () => void): void {
  const db = getDatabase();
  db.run('BEGIN IMMEDIATE');
  try {
    action();
    db.run('COMMIT');
  } catch (error) {
    db.run('ROLLBACK');
    throw error;
  }
  persistDatabase();
}

function queryRows<T extends Record<string, unknown>>(
  sql: string,
  values: Array<string | number | null> = []
): T[] {
  const statement = getDatabase().prepare(sql, values);
  try {
    const rows: T[] = [];
    while (statement.step()) {
      rows.push(statement.getAsObject() as T);
    }
    return rows;
  } finally {
    statement.free();
  }
}

function writeUser(user: UserRecord, insertOnly = false): void {
  const conflictClause = insertOnly
    ? 'INSERT OR IGNORE'
    : 'INSERT';
  const updateClause = insertOnly
    ? ''
    : `ON CONFLICT(id) DO UPDATE SET
        email_or_mobile = excluded.email_or_mobile,
        role = excluded.role,
        department = excluded.department,
        payload_json = excluded.payload_json`;
  getDatabase().run(
    `${conflictClause} INTO users (id, email_or_mobile, role, department, payload_json)
     VALUES (?, ?, ?, ?, ?) ${updateClause}`,
    [
      user.id,
      user.emailOrMobile,
      user.role,
      user.department || null,
      JSON.stringify(user),
    ]
  );
}

function writeComplaint(complaint: ComplaintRecord, insertOnly = false): void {
  const conflictClause = insertOnly
    ? 'INSERT OR IGNORE'
    : 'INSERT';
  const updateClause = insertOnly
    ? ''
    : `ON CONFLICT(id) DO UPDATE SET
        tracking_id = excluded.tracking_id,
        citizen_id = excluded.citizen_id,
        category = excluded.category,
        status = excluded.status,
        created_at = excluded.created_at,
        updated_at = excluded.updated_at,
        priority_score = excluded.priority_score,
        payload_json = excluded.payload_json`;
  const db = getDatabase();
  db.run(
    `${conflictClause} INTO complaints
      (id, tracking_id, citizen_id, category, status, created_at, updated_at, priority_score, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ${updateClause}`,
    [
      complaint.id,
      complaint.trackingId,
      complaint.citizenId,
      complaint.category,
      complaint.status,
      complaint.createdAt,
      complaint.updatedAt,
      complaint.priority.totalScore,
      JSON.stringify(complaint),
    ]
  );
  db.run(
    `INSERT INTO complaint_locations (complaint_id, latitude, longitude, address, landmark, ward)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(complaint_id) DO UPDATE SET
       latitude = excluded.latitude,
       longitude = excluded.longitude,
       address = excluded.address,
       landmark = excluded.landmark,
       ward = excluded.ward`,
    [
      complaint.id,
      complaint.location.lat,
      complaint.location.lng,
      complaint.location.address,
      complaint.location.landmark || null,
      complaint.location.ward || null,
    ]
  );
}

function mapComplaintRow<T extends ComplaintRecord>(row: Record<string, unknown>): T {
  const complaint = JSON.parse(String(row.payload_json)) as T;
  if (row.latitude !== null && row.latitude !== undefined) {
    complaint.location = {
      ...complaint.location,
      lat: Number(row.latitude),
      lng: Number(row.longitude),
      address: String(row.address || ''),
      landmark: row.landmark ? String(row.landmark) : undefined,
      ward: row.ward ? String(row.ward) : undefined,
    };
  }
  return complaint;
}

export async function initializeDatabase<TUser extends UserRecord, TComplaint extends ComplaintRecord>(
  seedUsers: TUser[],
  seedComplaints: TComplaint[],
  databasePath?: string
): Promise<void> {
  if (database) {
    database.close();
    database = null;
  }

  const SQL = await initSqlJs({
    locateFile: (file) => path.join(path.dirname(require.resolve('sql.js')), file),
  });
  activeDatabasePath = resolveDatabasePath(databasePath);
  mkdirSync(path.dirname(activeDatabasePath), { recursive: true });

  database = existsSync(activeDatabasePath)
    ? new SQL.Database(new Uint8Array(readFileSync(activeDatabasePath)))
    : new SQL.Database();
  const db = getDatabase();
  db.run('PRAGMA foreign_keys = ON');
  db.run(`
    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email_or_mobile TEXT NOT NULL COLLATE NOCASE UNIQUE,
      role TEXT NOT NULL,
      department TEXT,
      payload_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS complaints (
      id TEXT PRIMARY KEY,
      tracking_id TEXT NOT NULL UNIQUE,
      citizen_id TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      priority_score REAL NOT NULL,
      payload_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS complaint_locations (
      complaint_id TEXT PRIMARY KEY REFERENCES complaints(id) ON DELETE CASCADE,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      address TEXT NOT NULL,
      landmark TEXT,
      ward TEXT
    );
    CREATE TABLE IF NOT EXISTS complaint_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS resolution_updates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL,
      note TEXT,
      photo_url TEXT,
      department_eta TEXT,
      assigned_to TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS complaints_citizen_idx ON complaints(citizen_id);
    CREATE INDEX IF NOT EXISTS complaints_category_status_idx ON complaints(category, status);
    CREATE INDEX IF NOT EXISTS complaints_created_idx ON complaints(created_at);
    CREATE INDEX IF NOT EXISTS complaint_locations_coordinates_idx ON complaint_locations(latitude, longitude);
  `);

  runTransaction(() => {
    const departments = [
      ['sadak', 'सड़क एवं PWD'],
      ['safai', 'सफाई एवं कचरा प्रबंधन'],
      ['bijli', 'विद्युत एवं स्ट्रीट लाइट'],
      ['jal', 'जल संस्थान व ड्रेनेज'],
    ];
    for (const [id, name] of departments) {
      db.run('INSERT OR IGNORE INTO departments (id, name) VALUES (?, ?)', [id, name]);
    }
    for (const user of seedUsers) writeUser(user, true);
    for (const complaint of seedComplaints) {
      const exists = queryRows<{ id: string }>('SELECT id FROM complaints WHERE id = ?', [complaint.id]);
      if (exists.length === 0) {
        writeComplaint(complaint, true);
        db.run(
          `INSERT INTO complaint_history (complaint_id, actor_id, status, note, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          [complaint.id, complaint.citizenId, complaint.status, 'प्रारंभिक नमूना रिकॉर्ड', complaint.createdAt]
        );
        if (complaint.status === 'ho_gaya') {
          db.run(
            `INSERT INTO resolution_updates
              (complaint_id, actor_id, note, photo_url, department_eta, assigned_to, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              complaint.id,
              'system',
              (complaint as ComplaintRecord & { resolutionNote?: string }).resolutionNote || null,
              (complaint as ComplaintRecord & { resolutionPhotoUrl?: string }).resolutionPhotoUrl || null,
              (complaint as ComplaintRecord & { departmentEta?: string }).departmentEta || null,
              (complaint as ComplaintRecord & { departmentAssignedTo?: string }).departmentAssignedTo || null,
              complaint.updatedAt,
            ]
          );
        }
      }
    }
  });
}

export function closeDatabase(): void {
  if (database) {
    database.close();
    database = null;
    activeDatabasePath = '';
  }
}

export function listUsers<T extends UserRecord>(): T[] {
  return queryRows<{ payload_json: string }>('SELECT payload_json FROM users ORDER BY id')
    .map((row) => JSON.parse(row.payload_json) as T);
}

export function findUserById<T extends UserRecord>(id: string): T | null {
  const rows = queryRows<{ payload_json: string }>(
    'SELECT payload_json FROM users WHERE id = ? LIMIT 1',
    [id]
  );
  return rows.length ? JSON.parse(rows[0].payload_json) as T : null;
}

export function findUserByEmail<T extends UserRecord>(emailOrMobile: string): T | null {
  const rows = queryRows<{ payload_json: string }>(
    'SELECT payload_json FROM users WHERE email_or_mobile = ? LIMIT 1',
    [emailOrMobile.trim()]
  );
  return rows.length ? JSON.parse(rows[0].payload_json) as T : null;
}

export function findUserByCredentials<T extends UserRecord & { passwordHash: string }>(
  emailOrMobile: string,
  password: string
): T | null {
  const rows = queryRows<{ payload_json: string }>(
    'SELECT payload_json FROM users WHERE email_or_mobile = ? LIMIT 1',
    [emailOrMobile.trim()]
  );
  if (!rows.length) return null;
  const user = JSON.parse(rows[0].payload_json) as T;
  return user.passwordHash === password.trim() ? user : null;
}

export function saveUser<T extends UserRecord>(user: T): void {
  runTransaction(() => writeUser(user));
}

export function listComplaints<T extends ComplaintRecord>(filters: ComplaintFilters = {}): T[] {
  const conditions: string[] = [];
  const values: Array<string | number | null> = [];
  if (filters.citizenId) {
    conditions.push('c.citizen_id = ?');
    values.push(filters.citizenId);
  }
  if (filters.category) {
    conditions.push('c.category = ?');
    values.push(filters.category);
  }
  if (filters.openOnly) {
    conditions.push("c.status != 'ho_gaya'");
  }
  if (filters.near) {
    const latitudeDelta = filters.near.radiusMeters / 111_320;
    const longitudeDelta = filters.near.radiusMeters /
      (111_320 * Math.max(Math.cos(filters.near.lat * Math.PI / 180), 0.01));
    conditions.push('l.latitude BETWEEN ? AND ?');
    conditions.push('l.longitude BETWEEN ? AND ?');
    values.push(
      filters.near.lat - latitudeDelta,
      filters.near.lat + latitudeDelta,
      filters.near.lng - longitudeDelta,
      filters.near.lng + longitudeDelta
    );
  }
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  return queryRows<Record<string, unknown>>(
    `SELECT c.payload_json, l.latitude, l.longitude, l.address, l.landmark, l.ward
     FROM complaints c
     LEFT JOIN complaint_locations l ON l.complaint_id = c.id
     ${whereClause}
     ORDER BY c.priority_score DESC, c.created_at ASC`,
    values
  ).map((row) => mapComplaintRow<T>(row));
}

export function findComplaintById<T extends ComplaintRecord>(id: string): T | null {
  const rows = queryRows<Record<string, unknown>>(
    `SELECT c.payload_json, l.latitude, l.longitude, l.address, l.landmark, l.ward
     FROM complaints c
     LEFT JOIN complaint_locations l ON l.complaint_id = c.id
     WHERE c.id = ? LIMIT 1`,
    [id]
  );
  return rows.length ? mapComplaintRow<T>(rows[0]) : null;
}

export function findNearbyComplaints<T extends ComplaintRecord>(
  category: string,
  lat: number,
  lng: number,
  radiusMeters = 500
): T[] {
  return listComplaints<T>({
    category,
    openOnly: true,
    near: { lat, lng, radiusMeters },
  });
}

export function saveComplaint<T extends ComplaintRecord>(complaint: T): void {
  runTransaction(() => writeComplaint(complaint));
}

export function saveComplaintUpdate<T extends ComplaintRecord>(
  complaint: T,
  event: ComplaintEvent
): void {
  runTransaction(() => {
    writeComplaint(complaint);
    getDatabase().run(
      `INSERT INTO complaint_history (complaint_id, actor_id, status, note, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [complaint.id, event.actorId, event.status, event.note || null, event.createdAt]
    );
    if (
      event.resolutionPhotoUrl !== undefined ||
      event.resolutionNote !== undefined ||
      event.departmentEta !== undefined ||
      event.assignedTo !== undefined
    ) {
      getDatabase().run(
        `INSERT INTO resolution_updates
          (complaint_id, actor_id, note, photo_url, department_eta, assigned_to, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          complaint.id,
          event.actorId,
          event.resolutionNote || event.note || null,
          event.resolutionPhotoUrl || null,
          event.departmentEta || null,
          event.assignedTo || null,
          event.createdAt,
        ]
      );
    }
  });
}

export function getComplaintAnalytics(): {
  totalComplaints: number;
  totalResolved: number;
  totalLate: number;
  totalCritical: number;
  departmentStats: Array<{
    department: string;
    nameHindi: string;
    total: number;
    pending: number;
    inProgress: number;
    resolved: number;
    late: number;
    critical: number;
  }>;
} {
  const complaints = listComplaints<AnalyticsComplaint>();
  const now = Date.now();
  const criticalByDepartment = new Map<string, number>();
  const lateByDepartment = new Map<string, number>();
  const lateComplaints = complaints.filter((complaint) =>
    complaint.status !== 'ho_gaya' &&
    now - Date.parse(complaint.createdAt) >
      (Number(complaint.slaHours) || 72) * 3_600_000
  );
  for (const complaint of lateComplaints) {
    lateByDepartment.set(complaint.category, (lateByDepartment.get(complaint.category) || 0) + 1);
  }
  for (const complaint of complaints) {
    if (complaint.status === 'ho_gaya') continue;
    const duplicates = complaints.filter((other) =>
      other.id !== complaint.id &&
      other.status !== 'ho_gaya' &&
      other.category === complaint.category &&
      areNearby(complaint.location, other.location) &&
      descriptionsAreSimilar(complaint.description, other.description)
    ).length;
    const rawSeverity = complaint.aiAnalysis?.detectedSeverity ?? complaint.aiAnalysis?.severity;
    const severity: PriorityLevel =
      rawSeverity === 'kam' || rawSeverity === 'madhyam' || rawSeverity === 'gambhir' || rawSeverity === 'turant'
        ? rawSeverity
        : rawSeverity === 'low'
          ? 'kam'
          : rawSeverity === 'high'
            ? 'gambhir'
            : rawSeverity === 'critical'
              ? 'turant'
              : 'madhyam';
    const priority = calculatePriority({
      severity,
      category: complaint.category as DepartmentType,
      weatherRisk: complaint.weather?.risk || 'normal',
      duplicateCount: duplicates,
      pendingHours: Math.max(0, Math.floor((now - Date.parse(complaint.createdAt)) / 3_600_000)),
      publicSafetyImpact: hasPublicSafetyImpact(complaint.description),
    });
    if (priority.level === 'turant') {
      criticalByDepartment.set(
        complaint.category,
        (criticalByDepartment.get(complaint.category) || 0) + 1
      );
    }
  }
  const rows = queryRows<{
    department: string;
    total: number;
    pending: number;
    in_progress: number;
    resolved: number;
  }>(
    `SELECT category AS department,
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'darj' THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN status = 'kaam_chalu' THEN 1 ELSE 0 END) AS in_progress,
       SUM(CASE WHEN status = 'ho_gaya' THEN 1 ELSE 0 END) AS resolved
     FROM complaints
     GROUP BY category`
  );
  const names: Record<string, string> = {
    sadak: 'सड़क एवं PWD',
    safai: 'सफाई एवं कचरा प्रबंधन',
    bijli: 'विद्युत एवं स्ट्रीट लाइट',
    jal: 'जल संस्थान व ड्रेनेज',
  };
  const departmentStats = ['sadak', 'safai', 'bijli', 'jal'].map((department) => {
    const row = rows.find((item) => item.department === department);
    return {
      department,
      nameHindi: names[department],
      total: Number(row?.total || 0),
      pending: Number(row?.pending || 0),
      inProgress: Number(row?.in_progress || 0),
      resolved: Number(row?.resolved || 0),
      late: lateByDepartment.get(department) || 0,
      critical: criticalByDepartment.get(department) || 0,
    };
  });
  const totals = queryRows<{ total: number; resolved: number }>(
    `SELECT COUNT(*) AS total,
       SUM(CASE WHEN status = 'ho_gaya' THEN 1 ELSE 0 END) AS resolved
     FROM complaints`
  )[0];
  return {
    totalComplaints: Number(totals?.total || 0),
    totalResolved: Number(totals?.resolved || 0),
    totalLate: lateComplaints.length,
    totalCritical: departmentStats.reduce((sum, stats) => sum + stats.critical, 0),
    departmentStats,
  };
}
