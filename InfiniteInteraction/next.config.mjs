import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin();

/** @type {import('next').NextConfig} */
const nextConfig = {
    output: 'standalone',
    outputFileTracingIncludes: { '/api/projects/*': ['./build/playback-v4/*','./LICENSE'] },
    serverExternalPackages: ['ffmpeg-static','ffprobe-static'],
    allowedDevOrigins: ['127.0.0.1'],
    experimental: {
        serverActions: {
            bodySizeLimit: '10mb',
        },
    },
};

export default withNextIntl(nextConfig);
