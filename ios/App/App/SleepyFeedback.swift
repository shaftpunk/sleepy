import Capacitor
import UIKit

@objc(SleepyFeedbackPlugin)
public class SleepyFeedbackPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SleepyFeedbackPlugin"
    public let jsName = "SleepyFeedback"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "selection", returnType: CAPPluginReturnPromise)
    ]
    @objc public func selection(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UISelectionFeedbackGenerator().selectionChanged()
            call.resolve()
        }
    }
}
import UserNotifications
import OSLog

@objc(SleepyPredictionReminderPlugin)
public class SleepyPredictionReminderPlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    public let identifier = "SleepyPredictionReminderPlugin"
    public let jsName = "SleepyPredictionReminder"
    private let requestID = "sleepy.next-onset"
    private let log = Logger(subsystem: "no.strandeconsulting.sleepy", category: "PreparationReminder")
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "visibleSources", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "testNotice", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "testReceipt", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "schedule", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise)
    ]
    public override func load() {
        bridge?.notificationRouter.localNotificationHandler = self
    }
    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        return (notification.request.identifier == requestID || notification.request.identifier.hasPrefix("sleepy.lab.")) ? [.banner, .list, .sound] : []
    }
    public func didReceive(response: UNNotificationResponse) {}
    // Read only the local OS envelope. Never return text, userInfo or device identifiers.
    @objc public func visibleSources(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getDeliveredNotifications { items in
            let recent = items.sorted { $0.date > $1.date }.prefix(5)
            let sources: [[String: Any]] = recent.map { item in
                let remote = item.request.trigger is UNPushNotificationTrigger
                return ["channel": remote ? "APNs" : "Local", "at": item.date.timeIntervalSince1970 * 1000]
            }
            call.resolve(["sources": sources])
        }
    }
    // Separate identifiers keep synthetic alerts outside the preparation slot.
    @objc public func testNotice(_ call: CAPPluginCall) {
        guard let id = call.getString("eventId"), UUID(uuidString: id) != nil,
              let body = call.getString("body"), body.count <= 512 else {
            call.reject("Invalid fixture"); return
        }
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { settings in
            guard settings.authorizationStatus == .authorized else {
                call.reject("Permission unavailable"); return
            }
            let content = UNMutableNotificationContent()
            content.title = "Sleepy · LOCAL · " + String(id.prefix(8))
            content.body = body
            content.sound = .default
            content.userInfo = ["eventId": id]
            let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 15, repeats: false)
            center.add(UNNotificationRequest(identifier: "sleepy.lab." + id, content: content, trigger: trigger)) { error in
                if error != nil { call.reject("Scheduling failed") } else { call.resolve() }
            }
        }
    }
    @objc public func testReceipt(_ call: CAPPluginCall) {
        guard let id = call.getString("eventId"), UUID(uuidString: id) != nil else {
            call.reject("Invalid fixture"); return
        }
        UNUserNotificationCenter.current().getDeliveredNotifications { items in
            let matches = items.filter { ($0.request.content.userInfo["eventId"] as? String) == id }
            guard let item = matches.first else { call.resolve(["count": 0]); return }
            call.resolve(["count": matches.count, "channel": item.request.trigger is UNPushNotificationTrigger ? "apns" : "local",
                          "at": item.date.timeIntervalSince1970 * 1000])
        }
    }
    @objc public func getState(_ call: CAPPluginCall) {
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { pending in
            center.getDeliveredNotifications { delivered in
                var state: [String: Any] = [:]
                if let request = pending.first(where: { $0.identifier == self.requestID }) {
                    var details = self.receipt(for: request)
                    details["title"] = request.content.title
                    details["body"] = request.content.body
                    state["pending"] = details
                }
                if let notification = delivered.first(where: { $0.request.identifier == self.requestID }) {
                    let details = self.receipt(for: notification.request)
                    if !details.isEmpty { state["delivered"] = details }
                }
                call.resolve(state)
            }
        }
    }
    private func receipt(for request: UNNotificationRequest) -> [String: Any] {
        guard let event = request.content.userInfo["event"] as? String,
              let at = request.content.userInfo["at"] as? NSNumber else { return [:] }
        return ["event": event, "at": at.doubleValue]
    }
    @objc public func cancel(_ call: CAPPluginCall) {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [requestID])
        center.getPendingNotificationRequests { pending in
            if pending.contains(where: { $0.identifier == self.requestID }) {
                call.reject("Reminder cancellation has not cleared the pending request")
            } else {
                self.log.notice("Preparation reminder pending request cleared")
                call.resolve()
            }
        }
    }
    @objc public func schedule(_ call: CAPPluginCall) {
        guard let at = call.getDouble("at"), at.isFinite, let event = call.getString("event"),
              let title = call.getString("title"),
              let body = call.getString("body") else { call.reject("Invalid reminder"); return }
        guard at / 1000 > Date().timeIntervalSince1970 else {
            call.reject("Reminder trigger has passed")
            return
        }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.userInfo = ["event": event, "at": at]
        // Bind the one-shot calendar trigger to an instant, even if the
        // device changes time zone before it fires.
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        let date = Date(timeIntervalSince1970: ceil(at / 1000))
        var components = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        components.calendar = calendar
        components.timeZone = calendar.timeZone
        let trigger = UNCalendarNotificationTrigger(dateMatching: components, repeats: false)
        let center = UNUserNotificationCenter.current()
        center.add(UNNotificationRequest(identifier: requestID, content: content, trigger: trigger)) { error in
            if let error = error { call.reject(error.localizedDescription); return }
            center.getPendingNotificationRequests { requests in
                let pending = requests.first { $0.identifier == self.requestID }
                let next = (pending?.trigger as? UNCalendarNotificationTrigger)?.nextTriggerDate()
                let pendingTime = next?.timeIntervalSince1970 ?? 0
                self.log.notice("Preparation reminder intended epoch seconds=\(at / 1000, privacy: .public) pending epoch seconds=\(pendingTime, privacy: .public)")
                call.resolve()
            }
        }
    }
}
