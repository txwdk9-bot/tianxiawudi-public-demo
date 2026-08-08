package cc.txwd.tianxiawudi.nativecore.traffic;

/**
 * Describes how confidently a traffic sample is tied to an Android package.
 *
 * <p>Total tunnel byte counts can be exact while per-app attribution remains unknown. The UI must
 * never present INFERRED or UNKNOWN rows as exact app usage.</p>
 */
public enum AttributionQuality {
    EXACT,
    INFERRED,
    UNKNOWN
}
