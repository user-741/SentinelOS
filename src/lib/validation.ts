import { z } from "zod";

export const idSchema = z.string().min(1).max(40).regex(/^[a-z0-9]+$/i, "Invalid id");

export const tagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(32)
  .regex(/^[a-z0-9][a-z0-9-_.]*$/, "Tags may contain letters, numbers, dashes, dots and underscores");

export const deviceUpdateSchema = z
  .object({
    ownerId: idSchema.nullable().optional(),
    groupId: idSchema.nullable().optional(),
    tags: z.array(tagSchema).max(12).optional(),
    maintenanceMode: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const deviceDeleteSchema = z.object({ confirmHostname: z.string().min(1).max(255) }).strict();

export const groupCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    description: z.string().trim().max(200).optional(),
  })
  .strict();

export const employeeCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().toLowerCase().email().max(254),
    department: z.string().trim().min(1).max(80),
    jobTitle: z.string().trim().min(1).max(120),
    adUsername: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, "Use their sign-in name, for example jsmith")
      .optional()
      .or(z.literal("").transform(() => null)),
  })
  .strict();

export const employeeUpdateSchema = employeeCreateSchema.partial().extend({ isActive: z.boolean().optional() }).strict();

export const userCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().toLowerCase().email().max(254),
    role: z.enum(["ADMIN", "TECHNICIAN", "VIEWER"]),
    password: z.string().min(12).max(128),
  })
  .strict();

export const userUpdateSchema = z
  .object({
    role: z.enum(["ADMIN", "TECHNICIAN", "VIEWER"]).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(12).max(128),
  })
  .strict();
