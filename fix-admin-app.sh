#!/bin/bash
sed -i 's/import { AdminGoogleSheets } from .\/pages\/admin\/AdminGoogleSheets.;/import { AdminGoogleSheets } from ".\/pages\/admin\/AdminGoogleSheets";\nimport { AdminAiMonitoring } from ".\/pages\/admin\/AdminAiMonitoring";/g' src/App.tsx
sed -i 's/<Route path="integrations\/google-sheets" element={<AdminGoogleSheets \/>} \/>/<Route path="integrations\/google-sheets" element={<AdminGoogleSheets \/>} \/>\n            <Route path="ai" element={<AdminAiMonitoring \/>} \/>/g' src/App.tsx
