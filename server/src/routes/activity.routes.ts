import { Router } from "express";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { listActivity } from "../repositories/activity.repository.js";
import { id, pageSchema, parse } from "../validation.js";

export const activityRouter = Router();

const querySchema = pageSchema.extend({ actor_id: id.optional() });

// For every member of staff: the Central Log is shared by the whole home.
activityRouter.get("/", requireAuth, async (req, res) => {
  const { actor_id, ...page } = parse(querySchema, req.query);
  res.setHeader("Cache-Control", "no-store");
  res.json({ activity: await listActivity(pool, { actorId: actor_id }, page) });
});
