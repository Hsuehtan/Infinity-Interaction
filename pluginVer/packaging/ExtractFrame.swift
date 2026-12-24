// macOS AVFoundation only. No subprocesses, network references or external data.
import Foundation
import AVFoundation
import ImageIO
import UniformTypeIdentifiers

func extract() throws {
    let args = ProcessInfo.processInfo.arguments
    guard args.count == 4, let target = Double(args[2]), target.isFinite, target >= 0 else { exit(1) }
    let asset = AVURLAsset(url: URL(fileURLWithPath: args[1]), options: [
        AVURLAssetReferenceRestrictionsKey: AVAssetReferenceRestrictions.forbidAll.rawValue,
        AVURLAssetPreferPreciseDurationAndTimingKey: true,
    ])
    guard let track = asset.tracks(withMediaType: .video).first,
          track.naturalSize.width * track.naturalSize.height <= 16_777_216,
          track.naturalSize.width <= 8192, track.naturalSize.height <= 8192,
          target <= asset.duration.seconds + 0.001 else { exit(2) }

    // Presentation timestamps can be out of decode order (B frames). Scan
    // compressed samples, sort by PTS, and only decode the desired frame.
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(track: track, outputSettings: nil)
    output.alwaysCopiesSampleData = false
    guard reader.canAdd(output) else { exit(3) }
    reader.add(output)
    guard reader.startReading() else { exit(4) }
    var times: [CMTime] = []
    while let t = autoreleasepool(invoking: { output.copyNextSampleBuffer()?.outputPresentationTimeStamp }) {
        guard times.count < 500_000 else { exit(5) }
        if t.isNumeric && t >= track.timeRange.start { times.append(t) }
    }
    guard reader.status == .completed, !times.isEmpty else { exit(6) }
    // The reader also emits boundary markers for MP4 edit lists. Use the
    // presentation timeline after applying edits and count each display PTS once.
    times.sort()
    times = times.enumerated().compactMap { i, t in
        (i > 0 && times[i-1] == t) || t >= asset.duration ? nil : t
    }
    guard !times.isEmpty else { exit(6) }
    let exclusive = args[3] == "before"
    let index = times.lastIndex { t in
        exclusive ? t.seconds < target - 1e-7 : t.seconds <= target + 1e-7
    } ?? 0
    let generator = AVAssetImageGenerator(asset: asset)
    generator.appliesPreferredTrackTransform = true
    generator.requestedTimeToleranceBefore = .zero
    generator.requestedTimeToleranceAfter = .zero
    var actual = CMTime.invalid
    let image = try generator.copyCGImage(at: times[index], actualTime: &actual)
    let png = NSMutableData()
    guard abs(actual.seconds - times[index].seconds) < 0.00001,
          let encoder = CGImageDestinationCreateWithData(png, UTType.png.identifier as CFString, 1, nil)
          else { exit(7) }
    CGImageDestinationAddImage(encoder, image, nil)
    guard CGImageDestinationFinalize(encoder), png.length < 64 * 1024 * 1024 else { exit(8) }
    let info = try JSONSerialization.data(withJSONObject: [
        "frameIndex": index, "sourceTime": actual.seconds, "width": image.width, "height": image.height,
    ])
    try FileHandle.standardError.write(contentsOf: info)
    try FileHandle.standardOutput.write(contentsOf: png as Data)
}
do { try extract() } catch { exit(9) }
