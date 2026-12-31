package studio.daixu;

interface IColor {
    boolean apply(int target,boolean hardClip) = 1;
    int[] sessions(int target) = 2;
    int scope() = 3;
    void destroy() = 16777114;
}
