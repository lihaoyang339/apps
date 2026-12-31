import Foundation

enum InterfaceLanguage: String {
    case chinese
    case english

    static let defaultsKey = "InterfaceLanguage"

    static var current: Self {
        UserDefaults.standard.string(forKey: defaultsKey).flatMap(Self.init(rawValue:)) ?? .chinese
    }
}

func localized(_ chinese: String, _ english: String) -> String {
    InterfaceLanguage.current == .english ? english : chinese
}
