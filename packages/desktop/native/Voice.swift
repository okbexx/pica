import AVFoundation
import Foundation
import Speech

// 一个进程对应一次本地听写。父进程关闭管道后立即结束，不在磁盘写入声音或转写。
struct Options: Decodable {
    let language: String
    let device: String
    let hotwords: [String]
}

func finish(_ result: [String: Any]) -> Never {
    if let data = try? JSONSerialization.data(withJSONObject: result) {
        FileHandle.standardOutput.write(data)
    }
    exit(0)
}
func fail(_ code: String) -> Never { finish(["error": code]) }
func microphoneStatus() -> String {
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: return "authorized"
    case .notDetermined: return "notDetermined"
    default: return "denied"
    }
}
func speechStatus() -> String {
    switch SFSpeechRecognizer.authorizationStatus() {
    case .authorized: return "authorized"
    case .notDetermined: return "notDetermined"
    default: return "denied"
    }
}
func microphones() -> [AVCaptureDevice] {
    if #available(macOS 14.0, *) {
        return AVCaptureDevice.DiscoverySession(deviceTypes: [.microphone, .external], mediaType: .audio, position: .unspecified).devices
    }
    return AVCaptureDevice.DiscoverySession(deviceTypes: [.builtInMicrophone, .externalUnknown], mediaType: .audio, position: .unspecified).devices
}

final class Dictation: NSObject, AVCaptureAudioDataOutputSampleBufferDelegate {
    let recognizer: SFSpeechRecognizer
    let options: Options
    let capture = AVCaptureSession()
    let request = SFSpeechAudioBufferRecognitionRequest()
    var task: SFSpeechRecognitionTask?
    var stopped = false

    init(_ options: Options, _ recognizer: SFSpeechRecognizer) {
        self.recognizer = recognizer
        self.options = options
        super.init()
    }
    func authorize() {
        if stopped { exit(0) }
        if microphoneStatus() == "notDetermined" {
            AVCaptureDevice.requestAccess(for: .audio) { _ in DispatchQueue.main.async { self.authorize() } }
            return
        }
        guard microphoneStatus() == "authorized" else { fail("microphone") }
        if speechStatus() == "notDetermined" {
            SFSpeechRecognizer.requestAuthorization { _ in DispatchQueue.main.async { self.authorize() } }
            return
        }
        guard speechStatus() == "authorized" else { fail("speech") }
        begin()
    }
    func begin() {
        guard recognizer.supportsOnDeviceRecognition else { fail("offline") }
        let device = options.device.isEmpty ? AVCaptureDevice.default(for: .audio) : microphones().first { $0.uniqueID == options.device }
        guard let device, let input = try? AVCaptureDeviceInput(device: device), capture.canAddInput(input) else { fail("device") }
        capture.addInput(input)
        let output = AVCaptureAudioDataOutput()
        output.setSampleBufferDelegate(self, queue: .main)
        guard capture.canAddOutput(output) else { fail("device") }
        capture.addOutput(output)
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = false
        request.contextualStrings = options.hotwords
        task = recognizer.recognitionTask(with: request) { result, error in
            if let result, result.isFinal {
                self.capture.stopRunning()
                finish(["text": result.bestTranscription.formattedString])
            }
            if let error {
                self.capture.stopRunning()
                fail((error as NSError).code == 1110 ? "silence" : "offline")
            }
        }
        capture.startRunning()
        if !capture.isRunning { fail("device") }
    }
    func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        if !stopped { request.appendAudioSampleBuffer(sample) }
    }
    func stop() {
        if stopped { return }
        stopped = true
        guard task != nil else { finish(["cancelled": true]) }
        capture.stopRunning()
        request.endAudio()
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { fail("timeout") }
    }
    func cancel() {
        stopped = true
        task?.cancel()
        capture.stopRunning()
        exit(0)
    }
}

guard let line = readLine(), let options = try? JSONDecoder().decode(Options.self, from: Data(line.utf8)) else { fail("options") }
let recognizer = SFSpeechRecognizer(locale: Locale(identifier: options.language))
if CommandLine.arguments.last == "info" {
    let devices = microphones().map { ["deviceId": $0.uniqueID, "label": $0.localizedName] }
    finish(["devices": devices, "microphone": microphoneStatus(), "speech": speechStatus(),
            "supported": recognizer?.supportsOnDeviceRecognition == true, "language": options.language])
}
guard CommandLine.arguments.last == "start", let recognizer, recognizer.supportsOnDeviceRecognition else { fail("offline") }
let dictation = Dictation(options, recognizer)
DispatchQueue.global().async {
    while let action = readLine() {
        DispatchQueue.main.async {
            if action == "stop" { dictation.stop() } else { dictation.cancel() }
        }
    }
    DispatchQueue.main.async { dictation.cancel() }
}
DispatchQueue.main.async { dictation.authorize() }
dispatchMain()
