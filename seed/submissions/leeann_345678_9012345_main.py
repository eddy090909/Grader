# Ann Lee
# classify numbers

for attempt in range(10):
    number = int(input("Enter a number: "))
    if number > 0:
        print("positive")
    elif number < 0:
        print("negative")
    else:
        print("zero")
