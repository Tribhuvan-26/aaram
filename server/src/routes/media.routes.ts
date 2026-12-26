import { raw, Router } from "express";
import { z } from "zod";
import { HttpError } from "../errors.js";
import * as service from "../services/media.service.js";
import type { AuthenticatedRequest } from "../types/auth.js";
import { id, parse, patientParams } from "../validation.js";

// Mounted behind requireAuth and requirePatientRead.
export const mediaRouter = Router({ mergeParams: true });

const querySchema = z.object({
  kind: z.enum(["photo", "voice"]),
  // The person shown or heard must have agreed before anything is stored.
  consent_given: z.literal("true"),
});

mediaRouter.post(
  "/",
  (req, _res, next) => {
    parse(querySchema, req.query);
    next();
  },
  raw({ type: () => true, limit: "8mb" }),
  async (req: AuthenticatedRequest, res) => {
    const { patientId } = parse(patientParams, req.params);
    const { kind } = parse(querySchema, req.query);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new HttpError(400, "The file is empty");
    }
    res.status(201).json({
      media: await service.saveMedia(req.user!, patientId, kind, req.body),
    });
  }
);

mediaRouter.get("/:mediaId", async (req, res) => {
  const { patientId, mediaId } = parse(
    patientParams.extend({ mediaId: id }),
    req.params
  );
  const { content_type, bytes } = await service.getMedia(patientId, mediaId);
  // A file never changes: a new recording gets a new ID.
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.setHeader("Accept-Ranges", "bytes");
  res.type(content_type);

  // iPhones play a recording only from a server that can send parts of it.
  const ranges = req.range(bytes.length);
  if (ranges === -1) {
    res.setHeader("Content-Range", `bytes */${bytes.length}`);
    res.status(416).end();
    return;
  }
  if (Array.isArray(ranges) && ranges.type === "bytes" && ranges.length === 1) {
    const { start, end } = ranges[0]!;
    res.setHeader("Content-Range", `bytes ${start}-${end}/${bytes.length}`);
    res.status(206).send(bytes.subarray(start, end + 1));
    return;
  }
  res.send(bytes);
});
