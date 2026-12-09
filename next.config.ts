import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // jsdom (pulled in by isomorphic-dompurify) transitively requires an
  // ESM-only package via require(), which breaks when webpack bundles it
  // into the server function. Keep it external so Node's own module
  // resolution loads it at runtime instead.
  serverExternalPackages: ["isomorphic-dompurify", "jsdom"],
  // The feature was first called Skill Confidence. Keep any link, bookmark or tester's
  // shared URL that used the old name working.
  async redirects() {
    return [
      { source: "/student/skill-confidence", destination: "/student/confidence-tracker", permanent: false },
      { source: "/instructor/courses/:id/skill-confidence", destination: "/instructor/courses/:id/confidence-tracker", permanent: false },
      { source: "/docs/student/skill-confidence", destination: "/docs/student/confidence-tracker", permanent: false },
      { source: "/docs/instructor/skill-confidence", destination: "/docs/instructor/confidence-tracker", permanent: false },
    ];
  },
};

export default nextConfig;
