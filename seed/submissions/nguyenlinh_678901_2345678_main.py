from helpers import classify, read_number


def main():
    for _ in range(10):
        number = read_number("Enter a number: ")
        print(classify(number))


if __name__ == "__main__":
    main()
