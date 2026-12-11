import { createAudienceMeasurement, AUDIENCE_LABELS } from './audience-client.js';
import { audienceConfig } from './audience-config.mjs';

const audience = createAudienceMeasurement(audienceConfig);
for (const host of document.querySelectorAll('[data-audience-preference]')) {
  audience.attachControl(host, AUDIENCE_LABELS);
}
audience.pageview(window.location.pathname);
