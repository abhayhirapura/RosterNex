import bcrypt from 'bcryptjs';
import { User, type Role } from '../models/User.js';
import { AppError } from '../utils/errors.js';
import { signToken, type AuthUser } from '../middleware/auth.js';

export async function login(email: string, password: string) {
  const user = await User.findOne({ email: email.toLowerCase().trim(), active: true }).select(
    '+passwordHash'
  );
  if (!user) throw AppError.unauthorized('Invalid email or password');
  const match = await bcrypt.compare(password, user.passwordHash);
  if (!match) throw AppError.unauthorized('Invalid email or password');

  user.lastLoginAt = new Date();
  await user.save();

  const authUser: AuthUser = {
    id: String(user._id),
    email: user.email,
    role: user.role as Role,
    employeeId: user.employee ? String(user.employee) : null,
  };
  const token = signToken(authUser);
  return {
    token,
    user: {
      id: authUser.id,
      email: user.email,
      name: user.name,
      role: user.role,
      employeeId: authUser.employeeId,
    },
  };
}

export async function me(userId: string) {
  const user = await User.findById(userId).populate('employee', 'empCode name pod');
  if (!user || !user.active) throw AppError.unauthorized();
  // `employee` is populated above, so derive the id from the referenced document
  // rather than stringifying the object (which previously produced a debug string).
  const employeeRef = user.employee as unknown as { _id?: unknown } | null;
  return {
    id: String(user._id),
    email: user.email,
    name: user.name,
    role: user.role,
    employeeId: employeeRef?._id ? String(employeeRef._id) : null,
    employee: user.employee ?? null,
  };
}

export async function createUser(input: {
  email: string;
  password: string;
  name: string;
  role: Role;
  employeeId?: string | null;
}) {
  const exists = await User.findOne({ email: input.email.toLowerCase().trim() });
  if (exists) throw AppError.conflict('Email already registered');
  const passwordHash = await bcrypt.hash(input.password, 10);
  const user = await User.create({
    email: input.email.toLowerCase().trim(),
    passwordHash,
    name: input.name,
    role: input.role,
    employee: input.employeeId ?? null,
  });
  return {
    id: String(user._id),
    email: user.email,
    name: user.name,
    role: user.role,
  };
}
