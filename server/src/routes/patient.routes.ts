import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.middleware.js";
import {
  requirePatientAccess,
  requirePatientRead,
} from "../middleware/patient-access.middleware.js";
import { requireAdmin } from "../middleware/require-admin.middleware.js";
import * as service from "../services/patient.service.js";
import type { AuthenticatedRequest } from "../types/auth.js";
import {
  id,
  language,
  mediaRef,
  pageSchema,
  parse,
  patientParams,
  text,
} from "../validation.js";
import { cardFieldRouter } from "./card-field.routes.js";
import { contactRouter } from "./contact.routes.js";
import { handoverRouter } from "./handover.routes.js";
import { mediaRouter } from "./media.routes.js";
import { observationRouter } from "./observation.routes.js";
import { questionRouter } from "./question.routes.js";
import { transcriptionRouter } from "./transcription.routes.js";
import { visitorRouter } from "./visitor.routes.js";

export const patientRouter = Router();

const createSchema = z.object({
  patient_code: z.string().regex(/^[A-Z0-9-]{1,32}$/),
  full_name: text(200),
  date_of_birth: z.iso
    .date()
    .refine((value) => value >= "1900-01-01" && Date.parse(value) <= Date.now())
    .nullish(),
  room_number: text(20).nullish(),
  preferred_language: language.nullish(),
  photo_ref: mediaRef.nullish(),
});

// "home" lists every active patient, for reading; the default lists one's own.
const listSchema = pageSchema.extend({
  scope: z.enum(["assigned", "home"]).default("assigned"),
});

// What the nurse at the bedside keeps up to date.
const careSchema = z
  .object({
    room_number: text(30).nullable(),
    memory_impairment: z.boolean(),
  })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0);

const updateSchema = createSchema
  .extend({ is_active: z.boolean() })
  .partial()
  .refine((changes) => Object.keys(changes).length > 0);

const assignmentParams = patientParams.extend({ assignmentId: id });

patientRouter.use(requireAuth, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

patientRouter.get("/", async (req: AuthenticatedRequest, res) => {
  const { scope, ...page } = parse(listSchema, req.query);
  res.json({ patients: await service.listPatients(req.user!, page, scope) });
});

patientRouter.post("/", requireAdmin, async (req: AuthenticatedRequest, res) => {
  const fields = parse(createSchema, req.body);
  res
    .status(201)
    .json({ patient: await service.createPatient(req.user!, fields) });
});

patientRouter.get("/:patientId", requirePatientRead, async (req, res) => {
  const { patientId } = parse(patientParams, req.params);
  res.json({ patient: await service.getPatient(patientId) });
});

// No access middleware: administrators must be able to reactivate a patient.
patientRouter.patch(
  "/:patientId",
  requireAdmin,
  async (req: AuthenticatedRequest, res) => {
    const { patientId } = parse(patientParams, req.params);
    const changes = parse(updateSchema, req.body);
    res.json({
      patient: await service.updatePatient(req.user!, patientId, changes),
    });
  }
);

patientRouter.patch(
  "/:patientId/care",
  requirePatientAccess,
  async (req: AuthenticatedRequest, res) => {
    const { patientId } = parse(patientParams, req.params);
    const changes = parse(careSchema, req.body);
    res.json({
      patient: await service.updatePatient(req.user!, patientId, changes),
    });
  }
);

patientRouter.get(
  "/:patientId/assignments",
  requirePatientRead,
  async (req, res) => {
    const { patientId } = parse(patientParams, req.params);
    res.json({ assignments: await service.listAssignments(patientId) });
  }
);

patientRouter.post(
  "/:patientId/assignments",
  requireAdmin,
  requirePatientAccess,
  async (req: AuthenticatedRequest, res) => {
    const { patientId } = parse(patientParams, req.params);
    const { nurse_id } = parse(z.object({ nurse_id: id }), req.body);
    res.status(201).json({
      assignment: await service.assignNurse(req.user!, patientId, nurse_id),
    });
  }
);

patientRouter.post(
  "/:patientId/assignments/:assignmentId/end",
  requireAdmin,
  async (req: AuthenticatedRequest, res) => {
    const { patientId, assignmentId } = parse(assignmentParams, req.params);
    res.json({
      assignment: await service.endAssignment(
        req.user!,
        patientId,
        assignmentId
      ),
    });
  }
);

patientRouter.use(
  "/:patientId/observations",
  requirePatientRead,
  observationRouter
);
patientRouter.use(
  "/:patientId/card-fields",
  requirePatientRead,
  cardFieldRouter
);
patientRouter.use("/:patientId/handovers", requirePatientRead, handoverRouter);
patientRouter.use("/:patientId/questions", requirePatientAccess, questionRouter);
patientRouter.use(
  "/:patientId/transcriptions",
  requirePatientAccess,
  transcriptionRouter
);
patientRouter.use("/:patientId/visitors", requirePatientRead, visitorRouter);
patientRouter.use("/:patientId/media", requirePatientRead, mediaRouter);
patientRouter.use("/:patientId/contact", requirePatientAccess, contactRouter);
