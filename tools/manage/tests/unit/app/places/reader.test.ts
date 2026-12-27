// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: Copyright contributors to the markurtz project

// The Timeline file's reader dying (out of memory on a huge file, say): a failed read that says
// why, never a crash of the server. A stand-in worker dies on start.
import { EventEmitter } from "node:events";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { tracksBeside } from "../../../../src/app/places/track.ts";
import { InputError } from "../../../../src/shared/job.ts";
import { scratch } from "../../../helpers/media.ts";

vi.mock("node:worker_threads", () => ({
  Worker: class extends EventEmitter {
    constructor() {
      super();
      queueMicrotask(() => {
        this.emit("error", new Error("Worker terminated due to reaching memory limit"));
        this.emit("exit", 1);
      });
    }
  },
}));

describe("the Timeline file's reader", { tags: ["smoke"] }, () => {
  test("a reader that dies is a failed read, with why", async () => {
    const d = scratch();
    const file = join(d, "Timeline.json");
    writeFileSync(file, "[]");
    const read = tracksBeside(join(d, "settings.yaml")).one(file);
    await expect(read).rejects.toThrow(InputError);
    await expect(read).rejects.toThrow(
      /couldn't read the location history file .*: Worker terminated/,
    );
  });
});
