import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Demo mode reads the synthetic emails and recorded extractions from disk at
  // runtime. The tracer cannot see those reads, so ship the files explicitly.
  outputFileTracingIncludes: {
    "/**": ["./test/fixtures/emails/*.json", "./test/fixtures/recorded/*.json"],
  },
};

export default nextConfig;
