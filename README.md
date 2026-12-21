# AccessTwin Home

Explore a residential floor plan, check wheelchair routes and compare proposed doorway changes. The competition build processes plans in your browser. It requires no account, credentials, model weights or cloud inference.

## Run locally

Use Node.js 22.21.1 and npm. Run `npm ci`, then `npm run dev`. Open the loopback URL printed by Vite. To verify the build, run `npm run lint`, `npm test` and `npm run build`. Serve the resulting `dist` directory over HTTPS or run `npm run preview`.

## Try it

1. Open a sample home and select a doorway in 2D Plan. Check its position in 3D Twin.
2. Open Simulate and select a destination. Check the reported route and clearance issues. Use AutoFix to preview a wider opening and compare scenarios.
3. For your own PNG, JPEG or PDF, choose Import plan and open Correction studio. Compare the source and draft. Correct walls, openings and rooms, then apply the draft.
4. Calibrate with a known distance, trace the building outline and select an entrance. Confirm measured widths individually. Export geometry JSON to keep edits. Open Checks to print the accessibility assessment.

Drafts can miss rooms, misread windows or leave walls disconnected. Check every opening and verify physical dimensions on site. A route simulation does not certify building accessibility, code compliance or structural feasibility. Proposed dimensions remain estimates.

## Implementation and privacy

React and TypeScript share validated plan geometry across the editor, Three.js scene and deterministic accessibility checks. A bounded workflow coordinates extraction and validation. The public configuration uses the browser detector only. Development research servers, private trial data, hosted inference infrastructure, datasets and model weights are excluded. Provider tests use mocks. Use synthetic plans for public demos and keep personal plans and exported measurements private.

## Credits

Project code is licensed under MIT. The wheelchair rider uses Microsoft Rocketbox under the [included MIT notice](public/rocketbox-license.txt). Materials and furnishing assets include [Poly Haven CC0 assets](https://polyhaven.com/license) and locally created geometry. Manrope uses the [SIL Open Font License](Manrope-LICENSE.txt). Dependencies retain their respective licenses.

## Optional local Copilot

Open Copilot for local guidance. Try “Can my wheelchair reach every room?” or “Make the bathroom accessible.” Review the proposed changes before approving them. The static release runs with local guidance and browser extraction.

For optional Gemini 3.1 Flash-Lite intent routing, use an authorized Vertex AI project. Keep the service-account key outside the repository. Set these server variables in your environment or in the ignored file `.env.copilot.local` and run `npm run dev:copilot`.

```dotenv
ENABLE_EXTERNAL_COPILOT=yes
COPILOT_PROVIDER=vertex
GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/outside/repository.json
COPILOT_MAX_USD=0.05
```

Use the opt-in checkbox on the loopback site. Unmatched questions, workflow stage, object counts, selection flag, scale status and previous intent may be sent to Google. Do not put sensitive details into questions. The adapter sends no plan images. The model selects a restricted tool and a guidance topic. Local checks calculate findings. The server limits requests to 32 calls, 32,000 tokens and up to USD 0.05 per process using configured list rates. Restarting resets these limits. This local adapter is not a hosted public API.
The public test run skips one legacy asset inspection when the private development rig is absent. The shipped wheelchair and its motion tests remain included.

## Hosted Copilot release

The optional AWS Lambda endpoint is defined in copilot-cloud/template.yaml. It uses a separate Secrets Manager credential and persistent DynamoDB reservations with a 4,000-call lifetime cap, 250 daily calls globally, 30 per IP daily and four per IP per minute. Deploy only under authorized AWS and Google accounts. The deployment script accepts the HTTPS production origin and a credential path outside this repository. Build with PUBLIC_COPILOT_ENDPOINT set to the resulting HTTPS API URL. Without that variable the static candidate uses deterministic guidance.
