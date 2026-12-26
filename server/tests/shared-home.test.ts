import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { pool } from "../src/db/pool.js";
import {
  NURSE,
  api,
  auditActions,
  newNote,
  newPatient,
  tokenFor,
  type Api,
} from "./helpers.js";

let priyaToken: string;
let admin: Api;
let priya: Api;
let rahul: Api;
let anjali: Api;
let pid: string;
let other: string;

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const M4A = Buffer.concat([
  Buffer.from([0, 0, 0, 24]),
  Buffer.from("ftypM4A 0123456789"),
]);

beforeAll(async () => {
  priyaToken = await tokenFor("priya");
  admin = api(await tokenFor("admin"));
  priya = api(priyaToken);
  rahul = api(await tokenFor("rahul"));
  anjali = api(await tokenFor("anjali"));
  pid = await newPatient(admin, NURSE.priya, NURSE.rahul);
  other = await newPatient(admin, NURSE.priya);
});

afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await pool.end();
});

describe("rejecting a handover", () => {
  const sent = async (incoming?: string) => {
    const { body } = await priya.post(`/patients/${pid}/handovers`, {
      incoming_nurse_id: incoming,
      period_start: "2026-01-01T08:00:00Z",
      period_end: "2026-01-01T20:00:00Z",
      summary: "Quiet.",
      source_observation_ids: [],
    });
    return `/patients/${pid}/handovers/${body.handover.id}`;
  };

  it("returns it to the outgoing nurse, who takes it back once", async () => {
    const path = await sent(NURSE.rahul);
    expect((await rahul.post(`${path}/reject`)).status).toBe(409); // a draft
    await priya.post(`${path}/confirm`);
    expect((await priya.post(`${path}/reject`)).status).toBe(403);
    expect((await priya.post(`${path}/take-back`)).status).toBe(409);

    const res = await rahul.post(`${path}/reject`);
    expect(res.status).toBe(200);
    expect(res.body.handover).toMatchObject({
      status: "rejected",
      rejected_by: NURSE.rahul,
      rejected_by_name: "Rahul Kumar",
      taken_back_at: null,
    });
    expect((await rahul.post(`${path}/acknowledge`)).status).toBe(409);
    expect((await rahul.post(`${path}/take-back`)).status).toBe(403);
    expect((await priya.post(`${path}/take-back`)).status).toBe(200);
    expect((await priya.post(`${path}/take-back`)).status).toBe(409);
    expect(await auditActions(path.split("/").at(-1)!)).toEqual([
      "handover.created",
      "handover.confirmed",
      "handover.rejected",
      "handover.taken_back",
    ]);
  });

  it("is only for the named nurse, and not after acknowledging", async () => {
    const path = await sent(NURSE.rahul);
    await priya.post(`${path}/confirm`);
    expect((await admin.post(`${path}/reject`)).status).toBe(403);
    expect((await anjali.post(`${path}/reject`)).status).toBe(404);
    expect((await rahul.post(`${path}/acknowledge`)).status).toBe(200);
    expect((await rahul.post(`${path}/reject`)).status).toBe(409);
  });
});

describe("activity", () => {
  it("shows every nurse what the home did, without the values", async () => {
    const note = await newNote(priya, other, "Private words.");
    const res = await rahul.get("/activity?limit=20");
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const entry = res.body.activity.find(
      (e: { entity_id: string }) => e.entity_id === note
    );
    expect(entry).toMatchObject({
      actor_name: "Priya Reddy",
      patient_id: other,
      action: "observation.created",
    });
    expect(Object.keys(entry)).not.toContain("new_values");
  });

  it("can be limited to one nurse, and needs a token", async () => {
    const res = await rahul.get(`/activity?actor_id=${NURSE.priya}`);
    const actors = new Set(
      res.body.activity.map((e: { actor_id: string }) => e.actor_id)
    );
    expect([...actors]).toEqual([NURSE.priya]);
    expect((await rahul.get("/activity?actor_id=x")).status).toBe(400);
    expect((await request(app).get("/api/v1/activity")).status).toBe(401);
  });
});

it("lets an assigned nurse record memory impairment and the room", async () => {
  const path = `/patients/${pid}`;
  expect((await priya.get(path)).body.patient.memory_impairment).toBe(false);
  const res = await priya.patch(`${path}/care`, {
    memory_impairment: true,
    room_number: "12",
  });
  expect(res.body.patient).toMatchObject({
    memory_impairment: true,
    room_number: "12",
  });
  // Only what a bedside nurse keeps can be changed here.
  await priya.patch(`${path}/care`, { full_name: "X", room_number: null });
  const { patient } = (await priya.get(path)).body;
  expect(patient).toMatchObject({
    full_name: "Test Patient",
    room_number: null,
    memory_impairment: true,
  });
  expect((await priya.patch(`${path}/care`, { full_name: "X" })).status).toBe(
    400
  );
});

describe("visitor photos and messages", () => {
  const upload = (
    patientId: string,
    kind: string,
    bytes: Buffer,
    consent = "&consent_given=true"
  ) =>
    request(app)
      .post(`/api/v1/patients/${patientId}/media?kind=${kind}${consent}`)
      .set("Authorization", `Bearer ${priyaToken}`)
      .set("Content-Type", "application/octet-stream")
      .send(bytes);

  it("keeps a file and serves it, whole or in part, to staff only", async () => {
    const { body, status } = await upload(pid, "voice", M4A);
    expect(status).toBe(201);
    expect(body.media).toMatchObject({ content_type: "audio/mp4" });
    const url = `/patients/${pid}/media/${body.media.id}`;
    const whole = await anjali.get(url).responseType("blob");
    expect(whole.status).toBe(200);
    expect(whole.headers["content-type"]).toBe("audio/mp4");
    expect(whole.headers["x-content-type-options"]).toBe("nosniff");
    expect(whole.body.equals(M4A)).toBe(true);
    const part = await anjali
      .get(url)
      .set("Range", "bytes=0-1")
      .responseType("blob");
    expect(part.status).toBe(206);
    expect(part.headers["content-range"]).toBe(`bytes 0-1/${M4A.length}`);
    expect(part.body).toHaveLength(2);
    expect((await anjali.get(url).set("Range", "bytes=999-")).status).toBe(416);
    expect((await request(app).get(`/api/v1${url}`)).status).toBe(401);
    // Never through another patient's path.
    expect(
      (await priya.get(`/patients/${other}/media/${body.media.id}`)).status
    ).toBe(404);
  });

  it("refuses files without consent, of another type, or empty", async () => {
    expect((await upload(pid, "photo", JPEG, "")).status).toBe(400);
    expect(
      (await upload(pid, "photo", Buffer.from("<script>alert(1)</script>")))
        .status
    ).toBe(415);
    expect((await upload(pid, "photo", M4A)).status).toBe(415);
    expect((await upload(pid, "photo", Buffer.alloc(0))).status).toBe(400);
    expect((await upload(pid, "film", JPEG)).status).toBe(400);
  });

  it("remembers the last visit, and replaces it when they come again", async () => {
    const photo = (await upload(pid, "photo", JPEG)).body.media.id;
    const first = (await upload(pid, "voice", M4A)).body.media.id;
    const made = await priya.post(`/patients/${pid}/visitors`, {
      full_name: "Meera",
      relationship: "Daughter",
      visit_purpose: "share a meal",
      photo_ref: photo,
      voice_message_ref: first,
      voice_ms: 4000,
      prompt_language: "te",
      consent_given: true,
    });
    expect(made.status).toBe(201);
    expect(made.body.visitor).toMatchObject({
      voice_ms: 4000,
      prompt_language: "te",
    });
    const path = `/patients/${pid}/visitors/${made.body.visitor.id}`;

    const second = (await upload(pid, "voice", M4A)).body.media.id;
    const again = await rahul.post(`${path}/visits`, {
      visit_purpose: "celebrate a birthday",
      voice_message_ref: second,
      voice_ms: 2500,
    });
    expect(again.body.visitor).toMatchObject({
      full_name: "Meera",
      photo_ref: photo,
      visit_purpose: "celebrate a birthday",
      voice_message_ref: second,
      voice_ms: 2500,
    });
    expect(Date.parse(again.body.visitor.visited_at)).toBeGreaterThanOrEqual(
      Date.parse(made.body.visitor.visited_at)
    );
    // Without a new message, an old one must not be played for this visit.
    const silent = await rahul.post(`${path}/visits`, {
      visit_purpose: "share a meal",
    });
    expect(silent.body.visitor).toMatchObject({
      voice_message_ref: null,
      voice_ms: 0,
    });
    expect(await auditActions(made.body.visitor.id)).toEqual([
      "visitor.created",
      "visitor.visited",
      "visitor.visited",
    ]);

    const edited = await priya.patch(path, { full_name: "Meera Rao" });
    expect(edited.body.visitor.full_name).toBe("Meera Rao");
    expect((await priya.patch(path, { consent_given: false })).status).toBe(400);
    expect(
      (await priya.patch(path, { consent_given: false, photo_ref: null }))
        .status
    ).toBe(200);
    expect((await anjali.patch(path, { full_name: "x" })).status).toBe(404);
    expect(
      (await priya.patch(`/patients/${other}/visitors/${made.body.visitor.id}`, {
        full_name: "x",
      })).status
    ).toBe(404);
  });

  it("does not attach another patient's file", async () => {
    const theirs = (await upload(other, "photo", JPEG)).body.media.id;
    const res = await priya.post(`/patients/${pid}/visitors`, {
      full_name: "Meera",
      photo_ref: theirs,
      consent_given: true,
    });
    expect(res.status).toBe(400);
  });
});

describe("facts from a note, right after saving", () => {
  const useAi = (facts: object[]) => {
    for (const name of ["AI_URL", "AI_MODEL", "AI_KEY"]) {
      vi.stubEnv(name, "http://ai.test");
    }
    const service = vi.fn(async () =>
      Response.json({
        choices: [
          { finish_reason: "stop", message: { content: JSON.stringify({ facts }) } },
        ],
      })
    );
    vi.stubGlobal("fetch", service);
    return service;
  };

  it("suggests them as pending, once", async () => {
    const service = useAi([
      { type: "avoid", key: "drink_milk", value: "Dislikes milk", quote: "दूध पसंद नहीं" },
    ]);
    const note = await newNote(priya, pid, "उन्हें दूध पसंद नहीं।");
    const path = `/patients/${pid}/observations/${note}/facts`;
    const res = await priya.post(path);
    expect(res.body).toEqual({ processing_status: "completed" });
    const { card_fields } = (
      await priya.get(`/patients/${pid}/card-fields?status=pending`)
    ).body;
    expect(card_fields).toContainEqual(
      expect.objectContaining({
        source_observation_id: note,
        field_value: "Dislikes milk",
        status: "pending",
      })
    );
    await priya.post(path);
    expect(service).toHaveBeenCalledTimes(1);
  });

  it("reads only this patient's note, and says when the AI is off", async () => {
    useAi([]);
    const note = await newNote(priya, other);
    expect(
      (await priya.post(`/patients/${pid}/observations/${note}/facts`)).status
    ).toBe(404);
    vi.stubEnv("AI_KEY", "");
    expect(
      (await priya.post(`/patients/${other}/observations/${note}/facts`)).status
    ).toBe(503);
  });
});
