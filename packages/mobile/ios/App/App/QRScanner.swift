import AVFoundation
import PhotosUI
import UIKit
import Vision

final class QRScanner: NSObject, PHPickerViewControllerDelegate {
    typealias Completion = (String?, String?) -> Void
    private let finish: Completion

    init(finish: @escaping Completion) { self.finish = finish }

    func present(on owner: UIViewController) {
        let menu = UIAlertController(title: nil, message: nil, preferredStyle: .actionSheet)
        menu.addAction(UIAlertAction(title: "扫描二维码", style: .default) { _ in
            AVCaptureDevice.requestAccess(for: .video) { allowed in
                DispatchQueue.main.async {
                    guard allowed else { self.finish(nil, "请允许使用相机，或从照片选择二维码"); return }
                    let scanner = CameraViewController()
                    scanner.finish = self.finish
                    scanner.modalPresentationStyle = .fullScreen
                    owner.present(scanner, animated: true)
                }
            }
        })
        menu.addAction(UIAlertAction(title: "从照片选择", style: .default) { _ in
            var options = PHPickerConfiguration()
            options.filter = .images
            options.selectionLimit = 1
            let picker = PHPickerViewController(configuration: options)
            picker.delegate = self
            owner.present(picker, animated: true)
        })
        menu.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in self.finish(nil, nil) })
        if let popover = menu.popoverPresentationController {
            popover.sourceView = owner.view
            popover.sourceRect = CGRect(x: owner.view.bounds.midX, y: owner.view.bounds.midY, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        owner.present(menu, animated: true)
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard let item = results.first?.itemProvider else { finish(nil, nil); return }
        item.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
            let request = VNDetectBarcodesRequest()
            request.symbologies = [.qr]
            if let data { try? VNImageRequestHandler(data: data).perform([request]) }
            let value = request.results?.first?.payloadStringValue
            DispatchQueue.main.async { self.finish(value, value == nil ? "未识别到二维码，请选择清晰的图片" : nil) }
        }
    }
}

private final class CameraViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var finish: QRScanner.Completion?
    private let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "org.pica.companion.camera")
    private lazy var preview = AVCaptureVideoPreviewLayer(session: session)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        preview.videoGravity = .resizeAspectFill
        view.layer.addSublayer(preview)
        var config = UIButton.Configuration.filled()
        config.title = "取消"
        config.baseBackgroundColor = .darkGray
        let close = UIButton(configuration: config, primaryAction: UIAction { [weak self] _ in self?.close(nil) })
        close.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(close)
        NSLayoutConstraint.activate([
            close.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            close.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 12),
            close.heightAnchor.constraint(greaterThanOrEqualToConstant: 44)
        ])
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        preview.frame = view.bounds
        if let orientation = view.window?.windowScene?.interfaceOrientation,
           let video = AVCaptureVideoOrientation(rawValue: orientation.rawValue) {
            preview.connection?.videoOrientation = video
        }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        queue.async { [self] in
            let output = AVCaptureMetadataOutput()
            guard let camera = AVCaptureDevice.default(for: .video), let input = try? AVCaptureDeviceInput(device: camera),
                  session.canAddInput(input), session.canAddOutput(output) else {
                DispatchQueue.main.async { self.close(nil, error: "相机不可用，请从照片选择二维码") }
                return
            }
            session.addInput(input)
            session.addOutput(output)
            output.setMetadataObjectsDelegate(self, queue: .main)
            output.metadataObjectTypes = [.qr]
            session.startRunning()
        }
    }

    func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject], from connection: AVCaptureConnection) {
        if let code = objects.first as? AVMetadataMachineReadableCodeObject, let value = code.stringValue { close(value) }
    }

    private func close(_ value: String?, error: String? = nil) {
        guard let finish else { return }
        self.finish = nil
        queue.async { [session] in session.stopRunning() }
        dismiss(animated: true) { finish(value, error) }
    }
}
