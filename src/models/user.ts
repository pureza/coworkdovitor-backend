export interface User {
  id: number;
  name: string;
  email: string;
  createdAt: string;
}

export interface UserAuthRecord extends User {
  passwordHash: string;
  tokenVersion: number;
  disabled: boolean;
}

export interface UserDraft {
  name: string;
  email: string;
  password: string;
}
