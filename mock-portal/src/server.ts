import { createMockPortalApp } from "./index.js";

const port = Number(process.env.MOCK_PORTAL_PORT || 4100);
const { app } = createMockPortalApp();

app.listen(port, "127.0.0.1", () => {
  console.log(`CareerPilot Mock Job Portal listening on http://127.0.0.1:${port}`);
});
