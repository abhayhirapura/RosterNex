 
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../config/db.js';
import {
  AuditLog,
  Brand,
  BrandProcessConfig,
  CompOff,
  DailyRosterEntry,
  Employee,
  EmployeeAvailability,
  EmployeePreference,
  EmployeeSkill,
  LeaveRequest,
  MonthlyRoster,
  Notification,
  Pod,
  Process,
  PublicHoliday,
  ResourceAssignment,
  RosterVersion,
  SchedulingConflict,
  Shift,
  Skill,
  User,
  WeeklyOffRule,
} from '../models/index.js';

/**
 * Idempotent demo seed for RosterNex. All data is fictional.
 * Running twice does not duplicate records. FORCE=true wipes and reseeds.
 *
 * Design notes (kept in sync with docs/SAMPLE_DATA.md):
 * - 30 active employees across 5 pods (6 each), +2 inactive.
 * - 25 brands: 20 single-resource (one dedicated primary), 5 multi-resource (2-3 staff).
 * - Every employee holds CS plus pod-specific skills so brand-wide assignments work.
 * - Approved leave/comp-off/unavailability always have a designated backup where the
 *   demo expects recovery; one intentionally infeasible date (2027-02-14) exists.
 */

const FORCE = process.env.FORCE === 'true';

const SKILLS = [
  { code: 'CS', name: 'Customer Support' },
  { code: 'CHAT', name: 'Live Chat' },
  { code: 'EMAIL', name: 'Email Support' },
  { code: 'CALL', name: 'Voice Calls' },
  { code: 'ACC', name: 'Abandoned Cart Conversion' },
  { code: 'RET', name: 'Customer Retention' },
  { code: 'NDR', name: 'NDR Management' },
  { code: 'QA', name: 'Quality Audit' },
  { code: 'TRAIN', name: 'Training & Coaching' },
  { code: 'ESC', name: 'Escalation Handling' },
];

const SHIFTS = [
  { code: 'GEN', name: 'General Shift', start: '09:00', end: '18:00', overnight: false, compatibleWith: ['EVE'], order: 1 },
  { code: 'EVE', name: 'Evening Shift', start: '18:00', end: '03:00', overnight: true, compatibleWith: ['GEN', 'MOR'], order: 2 },
  { code: 'MOR', name: 'Morning Shift', start: '06:00', end: '15:00', overnight: false, compatibleWith: ['EVE'], order: 3 },
  { code: 'MID', name: 'Mid Shift', start: '10:00', end: '19:00', overnight: false, compatibleWith: [], order: 4 },
];

const PODS = [
  { code: 'POD-CX', name: 'Customer Experience Pod', description: 'Customer support and escalations across D2C brands.' },
  { code: 'POD-GR', name: 'Growth Pod', description: 'Abandoned cart conversion and acquisition support.' },
  { code: 'POD-RT', name: 'Retention Pod', description: 'Win-back, loyalty and retention programmes.' },
  { code: 'POD-OP', name: 'Operations Pod', description: 'NDR, logistics coordination and operational support.' },
  { code: 'POD-QL', name: 'Quality Pod', description: 'Quality audits, training and compliance.' },
];

const NAMES = [
  'Aarav Sharma', 'Vivaan Mehta', 'Aditya Rao', 'Arjun Nair', 'Vihaan Gupta', 'Sai Krishnan',
  'Reyansh Iyer', 'Krishna Patel', 'Ishaan Verma', 'Atharv Joshi', 'Aanya Kapoor', 'Diya Malhotra',
  'Ananya Singh', 'Riya Sharma', 'Sara Khan', 'Pooja Reddy', 'Nisha Verma', 'Tanvi Rao',
  'Meera Iyer', 'Kavya Gupta', 'Zara Sheikh', 'Ishita Bose', 'Nandini Roy', 'Harsh Vora',
  'Karan Malhotra', 'Rohan Desai', 'Nikhil Joshi', 'Sameer Khan', 'Yash Trivedi', 'Divya Menon',
];
const INACTIVE_NAMES = ['Rahul Roy', 'Sneha Paul'];

const PROCESSES = [
  { code: 'CS', name: 'Customer Support', defaultShift: 'GEN', defaultMinStaffing: 1, workloadUnits: 1.0, skill: 'CS' },
  { code: 'ACC', name: 'Abandoned Cart Conversion', defaultShift: 'GEN', defaultMinStaffing: 1, workloadUnits: 1.0, skill: 'ACC' },
  { code: 'RET', name: 'Customer Retention', defaultShift: 'GEN', defaultMinStaffing: 1, workloadUnits: 1.0, skill: 'RET' },
  { code: 'NDR', name: 'NDR Management', defaultShift: 'GEN', defaultMinStaffing: 1, workloadUnits: 1.0, skill: 'NDR' },
  { code: 'QA', name: 'Quality Audit', defaultShift: 'GEN', defaultMinStaffing: 1, workloadUnits: 0.5, skill: 'QA' },
  { code: 'ESC', name: 'Escalation Management', defaultShift: 'GEN', defaultMinStaffing: 1, workloadUnits: 0.5, skill: 'ESC' },
];

const BRAND_DEFS: {
  code: string; name: string; client: string;
  calendarType: 'A' | 'B' | 'C'; podIdx: number;
  customWorkingWeekdays?: string[];
}[] = [
  { code: 'BRW', name: 'Brewly Coffee', client: 'Brewly Pvt Ltd', calendarType: 'A', podIdx: 0 },
  { code: 'WND', name: 'WanderNest Travel', client: 'WanderNest', calendarType: 'B', podIdx: 1 },
  { code: 'PWP', name: 'PawPrime Petcare', client: 'PawPrime', calendarType: 'C', podIdx: 2 },
  { code: 'GHB', name: 'GlowHerb Skincare', client: 'GlowHerb', calendarType: 'B', podIdx: 3 },
  { code: 'FFN', name: 'FitFuel Nutrition', client: 'FitFuel', calendarType: 'A', podIdx: 4 },
  { code: 'NNH', name: 'NestNook Home', client: 'NestNook', calendarType: 'C', podIdx: 0, customWorkingWeekdays: ['mon', 'tue', 'wed', 'thu', 'fri'] },
  { code: 'TTG', name: 'TechTrove Gadgets', client: 'TechTrove', calendarType: 'B', podIdx: 1 },
  { code: 'LLL', name: 'Loom & Lane Apparel', client: 'LoomLane', calendarType: 'B', podIdx: 2 },
  { code: 'ZBF', name: 'ZestBite Foods', client: 'ZestBite', calendarType: 'A', podIdx: 3 },
  { code: 'CCW', name: 'CalmCove Wellness', client: 'CalmCove', calendarType: 'C', podIdx: 4 },
  { code: 'UPW', name: 'UrbanPaws', client: 'UrbanPaws', calendarType: 'B', podIdx: 0 },
  { code: 'PLS', name: 'PureLock Security', client: 'PureLock', calendarType: 'C', podIdx: 1 },
  { code: 'MOC', name: 'Mintly Oral Care', client: 'Mintly', calendarType: 'B', podIdx: 2 },
  { code: 'SLT', name: 'SipLeaf Teas', client: 'SipLeaf', calendarType: 'A', podIdx: 3 },
  { code: 'DDF', name: 'DuskDawn Fragrance', client: 'DuskDawn', calendarType: 'C', podIdx: 4 },
  { code: 'TTO', name: 'TrailTread Outdoor', client: 'TrailTread', calendarType: 'B', podIdx: 0 },
  { code: 'BBX', name: 'BloomBox Florals', client: 'BloomBox', calendarType: 'C', podIdx: 1 },
  { code: 'KTC', name: 'KinderToy Co', client: 'KinderToy', calendarType: 'B', podIdx: 2 },
  { code: 'VGP', name: 'VitaGlow Pharma', client: 'VitaGlow', calendarType: 'A', podIdx: 3 },
  { code: 'APL', name: 'AeroPack Luggage', client: 'AeroPack', calendarType: 'C', podIdx: 4 },
  { code: 'CCS', name: 'CrispCrunch Snacks', client: 'CrispCrunch', calendarType: 'B', podIdx: 0 },
  { code: 'VVF', name: 'VelvetVogue Fashion', client: 'VelvetVogue', calendarType: 'B', podIdx: 1 },
  { code: 'AQF', name: 'AquaPure Filters', client: 'AquaPure', calendarType: 'C', podIdx: 2 },
  { code: 'SBA', name: 'SonicBeat Audio', client: 'SonicBeat', calendarType: 'A', podIdx: 3 },
  { code: 'GGG', name: 'GreenGrid Garden', client: 'GreenGrid', calendarType: 'B', podIdx: 4 },
];

/** Pod -> processes configured on its brands. */
const POD_PROCESSES: Record<number, string[]> = {
  0: ['CS', 'ESC'],
  1: ['ACC', 'CS'],
  2: ['RET', 'CS'],
  3: ['NDR', 'CS'],
  4: ['QA', 'CS'],
};

export async function seed(): Promise<void> {
  const alreadyConnected = mongoose.connection.readyState === 1;
  if (!alreadyConnected) await connectDb();
  console.log('[seed] connected');

  const existingUsers = await User.countDocuments({ email: { $regex: '@rosternex\\.demo$' } });
  if (existingUsers > 0 && !FORCE) {
    console.log('[seed] demo data already present — skipping (use FORCE=true to reseed)');
    if (!alreadyConnected) await disconnectDb();
    return;
  }

  if (FORCE) {
    console.log('[seed] FORCE=true — clearing demo data');
    await Promise.all([
      DailyRosterEntry.deleteMany({}),
      SchedulingConflict.deleteMany({}),
      RosterVersion.deleteMany({}),
      MonthlyRoster.deleteMany({}),
      ResourceAssignment.deleteMany({}),
      BrandProcessConfig.deleteMany({}),
      LeaveRequest.deleteMany({}),
      CompOff.deleteMany({}),
      EmployeeAvailability.deleteMany({}),
      EmployeePreference.deleteMany({}),
      WeeklyOffRule.deleteMany({}),
      PublicHoliday.deleteMany({}),
      Notification.deleteMany({}),
      AuditLog.deleteMany({}),
      EmployeeSkill.deleteMany({}),
      Employee.deleteMany({}),
      Brand.deleteMany({}),
      Process.deleteMany({}),
      Pod.deleteMany({}),
      Skill.deleteMany({}),
      Shift.deleteMany({}),
      User.deleteMany({ email: { $regex: '@rosternex\\.demo$' } }),
    ]);
  }

  /* Skills */
  const skillMap = new Map<string, string>();
  for (const s of SKILLS) {
    const doc = await Skill.findOneAndUpdate({ code: s.code }, { $setOnInsert: s }, { new: true, upsert: true });
    skillMap.set(s.code, String(doc._id));
  }
  const sid = (code: string) => skillMap.get(code)!;

  /* Shifts */
  for (const s of SHIFTS) await Shift.findOneAndUpdate({ code: s.code }, { $setOnInsert: s }, { upsert: true });

  /* Pods */
  const podIds: string[] = [];
  for (const p of PODS) {
    const doc = await Pod.findOneAndUpdate({ code: p.code }, { $setOnInsert: p }, { new: true, upsert: true });
    podIds.push(String(doc._id));
  }

  /* Processes */
  const procMap = new Map<string, string>();
  for (const p of PROCESSES) {
    const doc = await Process.findOneAndUpdate(
      { code: p.code },
      {
        $setOnInsert: {
          code: p.code, name: p.name, defaultShift: p.defaultShift,
          defaultMinStaffing: p.defaultMinStaffing, workloadUnits: p.workloadUnits,
          requiredSkills: [sid(p.skill)], requireAllSkills: false,
          description: `${p.name} for D2C brands`,
        },
      },
      { new: true, upsert: true }
    );
    procMap.set(p.code, String(doc._id));
  }

  /* Employees */
  const weeklyOffPattern = ['sun', 'sun', 'sun', 'sat', 'sun', 'wed', 'sun', 'mon', 'sun', 'sat'];
  const podSkillSets: Record<number, string[]> = {
    0: ['CS', 'CHAT', 'ESC'],
    1: ['ACC', 'EMAIL', 'CHAT', 'CS'],
    2: ['RET', 'EMAIL', 'CHAT', 'CS'],
    3: ['NDR', 'EMAIL', 'CALL', 'CS'],
    4: ['QA', 'TRAIN', 'CS'],
  };
  const employeeDocs: { id: string; code: string; podIdx: number; name: string; index: number }[] = [];
  const allNames = [...NAMES, ...INACTIVE_NAMES];
  const crossTrained = new Set<number>([3, 5, 8, 11, 13, 17, 18, 23, 26, 2, 22, 27]);

  for (let i = 0; i < allNames.length; i++) {
    const name = allNames[i];
    const podIdx = i % 5;
    const active = i < 30;
    const code = `EMP${String(i + 1).padStart(3, '0')}`;
    const email = `${code.toLowerCase()}@rosternex.demo`;
    const skills = new Set(podSkillSets[podIdx]);
    skills.add('CS');
    if (crossTrained.has(i)) {
      skills.add(podIdx === 3 ? 'RET' : 'NDR');
      skills.add('ACC');
    }
    if ([2, 17, 22].includes(i)) skills.add('QA');

    const doc = await Employee.findOneAndUpdate(
      { empCode: code },
      {
        $setOnInsert: {
          empCode: code, name, email, pod: podIds[podIdx],
          status: active ? 'active' : 'inactive',
          jobTitle: ['Support Specialist', 'Conversion Specialist', 'Retention Specialist', 'Operations Executive', 'Quality Analyst'][podIdx],
          dailyCapacity: i % 7 === 0 ? 2.0 : 3.0,
          weeklyOffType: i % 11 === 0 ? 'rotating' : 'fixed',
          weeklyOffDay: weeklyOffPattern[i % weeklyOffPattern.length],
          weeklyOffAnchor: 'sun',
          crossPodEligible: [3, 5, 8, 11, 13, 17, 18, 23, 26].includes(i),
          preferredShift: i % 5 === 0 ? 'EVE' : 'GEN',
          maxBrandsPerDay: 3,
          maxProcessesPerDay: 4,
          workingHours: { start: '09:00', end: '18:00' },
          skills: [...skills].map(sid),
          hireDate: '2024-01-15',
          notes: '',
        },
      },
      { new: true, upsert: true }
    );
    if (active) employeeDocs.push({ id: String(doc._id), code, podIdx, name, index: i });
    await EmployeeSkill.deleteMany({ employee: doc._id });
    await EmployeeSkill.insertMany([...skills].map((s) => ({ employee: doc._id, skill: sid(s) })), { ordered: false });
  }

  /* Pod leads = first active employee of each pod */
  for (let p = 0; p < 5; p++) {
    const lead = employeeDocs.find((e) => e.podIdx === p)!;
    await Pod.updateOne({ _id: podIds[p] }, { $set: { lead: lead.id } });
  }

  /* Brands */
  const brandIds: string[] = [];
  for (const b of BRAND_DEFS) {
    const doc = await Brand.findOneAndUpdate(
      { code: b.code },
      {
        $setOnInsert: {
          code: b.code, name: b.name, client: b.client, pod: podIds[b.podIdx],
          calendarType: b.calendarType, customWorkingWeekdays: b.customWorkingWeekdays ?? [],
          dateExceptions: [], status: 'active',
        },
      },
      { new: true, upsert: true }
    );
    brandIds.push(String(doc._id));
  }

  /* Helper: pod members and single-brand owner slot */
  const inPod = (podIdx: number) => employeeDocs.filter((e) => e.podIdx === podIdx);
  const ownerIdx = (brandIdx: number) => Math.floor(brandIdx / 5) % 6;
  const ownerOf = (brandIdx: number) => inPod(BRAND_DEFS[brandIdx].podIdx)[ownerIdx(brandIdx)];

  /* Users */
  const pw = await bcrypt.hash('Demo@12345', 10);
  const leadOf = (podIdx: number) => inPod(podIdx)[0];
  const userDefs = [
    { email: 'manager@rosternex.demo', name: 'Priya Menon (Ops Manager)', role: 'operationsManager', employee: null },
    { email: 'lead.cx@rosternex.demo', name: leadOf(0).name, role: 'podLead', employee: leadOf(0).id },
    { email: 'lead.gr@rosternex.demo', name: leadOf(1).name, role: 'podLead', employee: leadOf(1).id },
    { email: 'lead.rt@rosternex.demo', name: leadOf(2).name, role: 'podLead', employee: leadOf(2).id },
    { email: 'lead.op@rosternex.demo', name: leadOf(3).name, role: 'podLead', employee: leadOf(3).id },
    { email: 'lead.ql@rosternex.demo', name: leadOf(4).name, role: 'podLead', employee: leadOf(4).id },
    { email: 'emp.cx@rosternex.demo', name: employeeDocs[2].name, role: 'employee', employee: employeeDocs[2].id },
    { email: 'emp.op@rosternex.demo', name: employeeDocs[13].name, role: 'employee', employee: employeeDocs[13].id },
  ];
  for (const u of userDefs) {
    await User.findOneAndUpdate(
      { email: u.email },
      { $setOnInsert: { ...u, passwordHash: pw, active: true, demo: true } },
      { upsert: true }
    );
  }

  /* ---------------- Resource assignments ---------------- */
  const assignmentDefs: { employee: string; brand: string; process: string | null; type: 'primary' | 'backup' }[] = [];
  const add = (employee: string, brand: string, process: string | null, type: 'primary' | 'backup' = 'primary') =>
    assignmentDefs.push({ employee, brand, process, type });

  // 20 single-resource brands: one brand-wide dedicated primary
  for (let i = 0; i < 20; i++) add(ownerOf(i).id, brandIds[i], null, 'primary');

  // 5 multi-resource brands (2-3 staff each, process-specific)
  // brand 20 (POD-CX: CS + ESC): two primaries on different processes + CS backup
  add(inPod(0)[0].id, brandIds[20], procMap.get('CS')!);
  add(inPod(0)[1].id, brandIds[20], procMap.get('ESC')!);
  add(inPod(0)[2].id, brandIds[20], procMap.get('CS')!, 'backup');
  // brand 21 (POD-GR: ACC + CS): two employees SHARE the ACC process + CS on a free resource
  add(inPod(1)[5].id, brandIds[21], procMap.get('CS')!);
  add(inPod(1)[1].id, brandIds[21], procMap.get('ACC')!);
  add(inPod(1)[2].id, brandIds[21], procMap.get('ACC')!);
  // brand 22 (POD-RT: RET + CS): brand-wide + RET-specific (shared RET)
  add(inPod(2)[3].id, brandIds[22], null);
  add(inPod(2)[4].id, brandIds[22], procMap.get('RET')!);
  // brand 23 (POD-OP: NDR + CS): process split + two backups (intentionally tight date lives on CS)
  add(inPod(3)[1].id, brandIds[23], procMap.get('NDR')!);
  add(inPod(3)[2].id, brandIds[23], procMap.get('CS')!);
  add(inPod(3)[3].id, brandIds[23], procMap.get('NDR')!, 'backup');
  add(inPod(3)[4].id, brandIds[23], procMap.get('CS')!, 'backup');
  add(inPod(3)[5].id, brandIds[23], procMap.get('NDR')!, 'backup');
  // brand 24 (POD-QL: QA + CS): two brand-wide employees sharing everything
  add(inPod(4)[0].id, brandIds[24], null);
  add(inPod(4)[5].id, brandIds[24], null);

  // Designated cross-trained backups for single-resource brands (same pod, free employees preferred)
  // pod free employees (not single-brand owners): pod0:20,25 | pod1:21,26 | pod2:22,27 | pod3:23,28 | pod4:24,29
  const backupMap: Record<number, number[]> = {
    0: [20],   // Brewly (owner emp0 on approved leave 10-12 Dec)
    1: [21],   // WanderNest (owner works mon-sat only -> Sundays need backup)
    2: [22],   // PawPrime (extra hands for calendar-A CS)
    4: [24],   // FitFuel (owner unavailable 24-26 Dec)
    5: [25],   // NestNook (mon-fri brand)
    6: [26],   // TechTrove (owner on comp-off 15 Dec)
    7: [27],   // Loom & Lane (owner has MANDATORY Wednesday off)
    8: [23],   // ZestBite
    9: [24],   // CalmCove (owner works mon-fri -> Saturdays need backup)
    10: [25],  // UrbanPaws
    12: [22],  // Mintly
    14: [24],  // DuskDawn (owner on approved leave 18-19 Dec)
    16: [21],  // BloomBox
    18: [28],  // VitaGlow
  };
  for (const [brandIdx, emps] of Object.entries(backupMap)) {
    for (const empIdx of emps) {
      const emp = employeeDocs.find((e) => e.index === empIdx)!;
      add(emp.id, brandIds[Number(brandIdx)], null, 'backup');
    }
  }

  // Cross-brand backups (employees serving a second brand in another pod)
  const crossBrandPairs: [number, number][] = [[3, 6], [8, 11], [13, 15], [18, 19], [23, 9]];
  for (const [empIdx, brandIdx] of crossBrandPairs) {
    add(employeeDocs.find((e) => e.index === empIdx)!.id, brandIds[brandIdx], null, 'backup');
  }

  for (const a of assignmentDefs) {
    await ResourceAssignment.findOneAndUpdate(
      { employee: a.employee, brand: a.brand, process: a.process ?? null, type: a.type, startDate: '2026-01-01' },
      {
        $setOnInsert: {
          employee: a.employee, brand: a.brand, process: a.process ?? null, type: a.type,
          startDate: '2026-01-01', endDate: null, workloadAllocation: 1, active: true,
        },
      },
      { upsert: true }
    );
  }

  /* ---------------- Brand-process coverage configs ---------------- */
  type Cfg = {
    brandIdx: number; processCode: string;
    calendarType?: 'A' | 'B' | 'C';
    minStaffingByWeekday?: Record<string, number>;
    dateExceptions?: { date: string; closed?: boolean; open?: boolean; minStaffing?: number; reason?: string }[];
    shiftRequirements?: { shiftCode: string; minStaffing: number }[];
  };
  const configDefs: Cfg[] = [];
  for (let i = 0; i < BRAND_DEFS.length; i++) {
    for (const pc of POD_PROCESSES[BRAND_DEFS[i].podIdx]) configDefs.push({ brandIdx: i, processCode: pc });
  }
  // Process-level calendar override: PawPrime CS runs 365 days although brand is calendar C
  configDefs.push({ brandIdx: 2, processCode: 'CS', calendarType: 'A' });
  // Weekday-based minimum staffing: WanderNest CS needs 2 on Saturdays
  configDefs.push({ brandIdx: 1, processCode: 'CS', minStaffingByWeekday: { sat: 2 } });
  // Date-specific closure: ZestBite CS shut on 24 Dec
  configDefs.push({ brandIdx: 8, processCode: 'CS', dateExceptions: [{ date: '2026-12-24', closed: true, reason: 'Year-end shutdown' }] });
  // Two-shift coverage: SonicBeat NDR runs GEN + EVE
  configDefs.push({ brandIdx: 23, processCode: 'NDR', shiftRequirements: [{ shiftCode: 'GEN', minStaffing: 1 }, { shiftCode: 'EVE', minStaffing: 1 }] });
  // Intentionally infeasible date: SonicBeat CS needs 4 but only 2 are assigned (2027-02-14)
  configDefs.push({ brandIdx: 23, processCode: 'CS', dateExceptions: [{ date: '2027-02-14', minStaffing: 4, reason: 'Product launch surge' }] });

  const merged = new Map<string, Cfg>();
  for (const c of configDefs) {
    const key = `${c.brandIdx}|${c.processCode}`;
    const prev = merged.get(key);
    if (!prev) merged.set(key, { ...c });
    else
      merged.set(key, {
        ...prev, ...c,
        dateExceptions: [...(prev.dateExceptions ?? []), ...(c.dateExceptions ?? [])],
        minStaffingByWeekday: { ...(prev.minStaffingByWeekday ?? {}), ...(c.minStaffingByWeekday ?? {}) },
        shiftRequirements: c.shiftRequirements ?? prev.shiftRequirements,
        calendarType: c.calendarType ?? prev.calendarType,
      });
  }

  for (const c of merged.values()) {
    const brand = brandIds[c.brandIdx];
    const process = procMap.get(c.processCode)!;
    await BrandProcessConfig.findOneAndUpdate(
      { brand, process },
      {
        $setOnInsert: {
          brand, process, active: true, calendarType: c.calendarType ?? '',
          customWorkingWeekdays: [], dateExceptions: c.dateExceptions ?? [],
          defaultMinStaffing: 0, minStaffingByWeekday: c.minStaffingByWeekday ?? {},
          shiftRequirements: c.shiftRequirements ?? [], notes: '',
        },
      },
      { upsert: true }
    );
  }

  /* Public holidays */
  const holidays = [
    { date: '2026-08-15', name: 'Independence Day' },
    { date: '2026-10-02', name: 'Gandhi Jayanti' },
    { date: '2026-11-08', name: 'Diwali' },
    { date: '2026-12-25', name: 'Christmas' },
    { date: '2027-01-01', name: 'New Year Day' },
    { date: '2027-01-14', name: 'Makar Sankranti' },
  ];
  for (const h of holidays) {
    await PublicHoliday.findOneAndUpdate({ date: h.date, brand: null }, { $setOnInsert: { ...h, brand: null, active: true } }, { upsert: true });
  }

  /* Weekly-off rules */
  await WeeklyOffRule.findOneAndUpdate(
    { scope: 'global', employee: null, offDay: 'sun' },
    { $setOnInsert: { scope: 'global', employee: null, offDay: 'sun', mandatory: false, minRestDaysPerWeek: 1, active: true, notes: 'Preferred Sunday off (soft)' } },
    { upsert: true }
  );
  await WeeklyOffRule.findOneAndUpdate(
    { scope: 'employee', employee: employeeDocs[7].id, offDay: 'wed' },
    { $setOnInsert: { scope: 'employee', employee: employeeDocs[7].id, offDay: 'wed', mandatory: true, minRestDaysPerWeek: 1, active: true, notes: 'Contractual Wednesday rest' } },
    { upsert: true }
  );

  /* Availability */
  const avDefs = [
    { employee: employeeDocs[1].id, availableWeekdays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], exceptions: [], preferredStart: '10:00', preferredEnd: '19:00' },
    { employee: employeeDocs[4].id, availableWeekdays: [], exceptions: [{ date: '', startDate: '2026-12-24', endDate: '2026-12-26', available: false, reason: 'Family travel' }], preferredStart: '09:00', preferredEnd: '18:00' },
    { employee: employeeDocs[9].id, availableWeekdays: ['mon', 'tue', 'wed', 'thu', 'fri'], exceptions: [], preferredStart: '09:00', preferredEnd: '17:00' },
  ];
  for (const a of avDefs) {
    await EmployeeAvailability.findOneAndUpdate({ employee: a.employee }, { $setOnInsert: { ...a, active: true } }, { upsert: true });
  }

  /* Preferences */
  const prefDefs = [
    { employee: employeeDocs[0].id, preferredOffDay: 'sun', preferredShift: 'GEN' },
    { employee: employeeDocs[5].id, preferredOffDay: 'sat', preferredShift: 'EVE' },
    { employee: employeeDocs[10].id, preferredOffDay: 'mon', preferredShift: 'GEN' },
    { employee: employeeDocs[15].id, preferredOffDay: 'fri', preferredShift: '' },
  ];
  for (const p of prefDefs) {
    await EmployeePreference.findOneAndUpdate(
      { employee: p.employee },
      { $setOnInsert: { ...p, preferredBrands: [], avoidBrands: [], notes: '' } },
      { upsert: true }
    );
  }

  /* Leaves & comp-offs (Dec 2026 demo window) */
  await LeaveRequest.findOneAndUpdate(
    { employee: ownerOf(0).id, startDate: '2026-12-10', endDate: '2026-12-12' },
    {
      $setOnInsert: {
        employee: ownerOf(0).id, type: 'planned', startDate: '2026-12-10', endDate: '2026-12-12',
        reason: 'Family function', status: 'approved', decidedAt: new Date(),
        decisionNote: 'Approved by ops manager',
      },
    },
    { upsert: true }
  );
  await LeaveRequest.findOneAndUpdate(
    { employee: employeeDocs[14].id, startDate: '2026-12-18', endDate: '2026-12-19' },
    {
      $setOnInsert: {
        employee: employeeDocs[14].id, type: 'sick', startDate: '2026-12-18', endDate: '2026-12-19',
        reason: 'Medical leave', status: 'approved', decidedAt: new Date(),
      },
    },
    { upsert: true }
  );
  await LeaveRequest.findOneAndUpdate(
    { employee: employeeDocs[20].id, startDate: '2026-12-22', endDate: '2026-12-23' },
    { $setOnInsert: { employee: employeeDocs[20].id, type: 'planned', startDate: '2026-12-22', endDate: '2026-12-23', reason: 'Personal work', status: 'pending' } },
    { upsert: true }
  );
  await CompOff.findOneAndUpdate(
    { employee: employeeDocs[6].id, date: '2026-12-15' },
    { $setOnInsert: { employee: employeeDocs[6].id, date: '2026-12-15', reason: 'Comp for weekend work', status: 'approved', decidedAt: new Date() } },
    { upsert: true }
  );

  /* Generate demo rosters so a fresh clone has ready-to-view schedules */
  const { generateRosterForMonth } = await import('../services/rosterService.js');
  for (const [year, month] of [
    [2026, 12],
    [2027, 2],
  ] as const) {
    await generateRosterForMonth(year, month);
    console.log(`[seed] generated roster ${year}-${String(month).padStart(2, '0')}`);
  }

  const counts = {
    activeEmployees: await Employee.countDocuments({ status: 'active' }),
    inactiveEmployees: await Employee.countDocuments({ status: 'inactive' }),
    brands: await Brand.countDocuments({}),
    pods: await Pod.countDocuments({}),
    processes: await Process.countDocuments({}),
    assignments: await ResourceAssignment.countDocuments({}),
    primaryAssignments: await ResourceAssignment.countDocuments({ type: 'primary' }),
    backupAssignments: await ResourceAssignment.countDocuments({ type: 'backup' }),
    configs: await BrandProcessConfig.countDocuments({}),
    leaves: await LeaveRequest.countDocuments({}),
    compOffs: await CompOff.countDocuments({}),
    holidays: await PublicHoliday.countDocuments({}),
    users: await User.countDocuments({}),
  };
  console.log('[seed] complete:', JSON.stringify(counts, null, 2));
  if (!alreadyConnected) await disconnectDb();
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop()!);
if (isMain) {
  connectDb()
    .then(() => seed())
    .then(() => disconnectDb())
    .catch((err) => {
      console.error('[seed] failed', err);
      process.exitCode = 1;
      disconnectDb().finally(() => process.exit(1));
    });
}
