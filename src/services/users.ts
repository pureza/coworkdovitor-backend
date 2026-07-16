import { hashPassword } from "../auth/password.js";
import { NotFoundError, ValidationError, translatePgError } from "../errors.js";
import type { User, UserDraft } from "../models/user.js";
import { insertUser, setUserDisabled, updateUserPassword } from "../repositories/users.js";
import { MIN_PASSWORD_LENGTH, isEmail, isValidPassword } from "../validation.js";

const PASSWORD_POLICY = `password must be at least ${MIN_PASSWORD_LENGTH} characters`;

export async function createUser(draft: UserDraft): Promise<User> {
  const name = draft.name.trim();
  if (name.length === 0) throw new ValidationError("name is required");
  if (!isEmail(draft.email)) throw new ValidationError("email must be a valid email address");
  if (!isValidPassword(draft.password)) throw new ValidationError(PASSWORD_POLICY);

  const passwordHash = await hashPassword(draft.password);
  try {
    return await insertUser({ name, email: draft.email.toLowerCase(), passwordHash });
  } catch (err) {
    translatePgError(err);
  }
}

export async function resetPassword(id: number, newPassword: string): Promise<void> {
  if (!isValidPassword(newPassword)) throw new ValidationError(PASSWORD_POLICY);
  const passwordHash = await hashPassword(newPassword);
  const ok = await updateUserPassword(id, passwordHash);
  if (!ok) throw new NotFoundError("User not found");
}

export async function setDisabled(id: number, disabled: boolean): Promise<void> {
  const ok = await setUserDisabled(id, disabled);
  if (!ok) throw new NotFoundError("User not found");
}
