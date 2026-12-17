#!/usr/bin/env node
import { randomBytes } from "node:crypto";

// Prints a high-entropy admin token for CONTROL_PLANE_ADMIN_TOKEN.
// Store it in server env only; never expose it to the browser.
process.stdout.write(`rca_${randomBytes(48).toString("base64url")}\n`);
